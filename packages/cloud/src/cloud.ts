import { createPublicKey, type KeyObject } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import {
  accountById,
  entitlementPayloadOf,
  normaliseEmail,
  planOf,
  signInAccount,
} from './accounts.ts';
import { rateLimitBucketOf } from './address-buckets.ts';
import { openCloudDatabase } from './database.ts';
import {
  createDeviceSession,
  revokeDeviceSession,
  sessionOfToken,
  sessionsOfAccount,
} from './device-sessions.ts';
import { signEntitlement } from './entitlement-signing.ts';
import { type Mailer, signInCodeMessage } from './mailer.ts';
import { codeHasherOf, issueSignInCode, redeemSignInCode } from './sign-in-codes.ts';

export interface CloudServerOptions {
  readonly host: string;
  readonly port: number;
  readonly stateDir: string;
  readonly trialDays: number;
  readonly signingKey: KeyObject;
  readonly mailer: Mailer;
  readonly now?: () => Date;
  readonly log?: (line: string) => void;
}

export interface RunningCloud {
  readonly url: string;
  readonly close: () => Promise<void>;
}

class Refusal extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
  }
}

type JsonObject = Readonly<Record<string, unknown>>;

const largestBodyBytes = 16 * 1024;
const longestDeviceName = 100;
const wrongCode = 'The code is wrong or has expired';
const sessionPath = /^\/v1\/sessions\/(\d{1,15})$/;

export async function startCloud(options: CloudServerOptions): Promise<RunningCloud> {
  const db = openCloudDatabase(options.stateDir);
  const now = options.now ?? (() => new Date());
  const log = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const hashCode = codeHasherOf(options.signingKey);
  const publicKeyPem = createPublicKey(options.signingKey)
    .export({ type: 'spki', format: 'pem' })
    .toString();

  const requestCode = async (request: IncomingMessage): Promise<JsonObject> => {
    const body = await jsonBodyOf(request);
    const email = emailOf(body);
    const code = issueSignInCode(db, hashCode, { email, ip: clientIpOf(request), now: now() });
    if (code !== null) {
      options.mailer.send(signInCodeMessage(email, code)).catch((error: unknown) => {
        log(`tracker-cloud: a sign-in email was not sent: ${messageOf(error)}`);
      });
    }
    return { sent: true };
  };

  const verifyCode = async (request: IncomingMessage): Promise<JsonObject> => {
    const body = await jsonBodyOf(request);
    const email = emailOf(body);
    const code = typeof body['code'] === 'string' ? body['code'].trim() : '';
    const deviceName = deviceNameOf(body);
    const at = now();
    const attempt = { email, code, ip: clientIpOf(request), now: at };
    if (!redeemSignInCode(db, hashCode, attempt)) throw new Refusal(400, wrongCode);
    const account = signInAccount(db, email, options.trialDays, at);
    return { token: createDeviceSession(db, account.id, deviceName, at) };
  };

  const describeAccount = (request: IncomingMessage): JsonObject => {
    const at = now();
    const caller = callerOf(db, request, at);
    const account = accountById(db, caller.accountId);
    if (account === null) throw new Refusal(401, 'Sign in again');
    return {
      email: account.email,
      plan: planOf(account, at),
      proUntil: account.proUntil === null ? null : new Date(account.proUntil).toISOString(),
      payments: [],
      sessions: sessionsOfAccount(db, account.id).map((session) => ({
        id: session.id,
        name: session.name,
        createdAt: new Date(session.createdAt).toISOString(),
        lastSeenAt: new Date(session.lastSeenAt).toISOString(),
        current: session.id === caller.id,
      })),
      entitlement: signEntitlement(options.signingKey, entitlementPayloadOf(account, at)),
    };
  };

  const revokeSession = (request: IncomingMessage, sessionId: number): JsonObject => {
    const at = now();
    const caller = callerOf(db, request, at);
    if (!revokeDeviceSession(db, caller.accountId, sessionId, at)) {
      throw new Refusal(404, 'No such session');
    }
    return { revoked: true };
  };

  const signOut = (request: IncomingMessage): JsonObject => {
    const at = now();
    const caller = callerOf(db, request, at);
    revokeDeviceSession(db, caller.accountId, caller.id, at);
    return { signedOut: true };
  };

  const answer = async (request: IncomingMessage): Promise<JsonObject> => {
    const path = pathOf(request.url ?? '/');
    const method = request.method ?? 'GET';
    const routes: Readonly<Record<string, Readonly<Record<string, () => Promise<JsonObject>>>>> = {
      '/v1/sign-in': { POST: () => requestCode(request) },
      '/v1/sign-in/verify': { POST: () => verifyCode(request) },
      '/v1/me': { GET: () => Promise.resolve(describeAccount(request)) },
      '/v1/sign-out': { POST: () => Promise.resolve(signOut(request)) },
      '/v1/public-key': { GET: () => Promise.resolve({ publicKey: publicKeyPem }) },
    };
    const sessionId = sessionPath.exec(path)?.[1];
    const handlers =
      sessionId === undefined
        ? routes[path]
        : { DELETE: () => Promise.resolve(revokeSession(request, Number(sessionId))) };
    if (handlers === undefined) throw new Refusal(404, 'Not found');
    const handler = handlers[method];
    if (handler === undefined) throw new Refusal(405, 'Method not allowed');
    return handler();
  };

  const server = createServer((request, response) => {
    answer(request).then(
      (body) => {
        sendJson(response, 200, body);
      },
      (error: unknown) => {
        if (error instanceof Refusal) {
          if (error.status === 413) response.setHeader('connection', 'close');
          sendJson(response, error.status, { error: error.message });
          return;
        }
        log(
          `tracker-cloud: ${request.method ?? 'GET'} ${pathOf(request.url ?? '/')} failed: ${messageOf(error)}`,
        );
        sendJson(response, 500, { error: 'Something went wrong' });
      },
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The cloud has no port');
  const shownHost = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  return {
    url: `http://${shownHost}:${String(address.port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

function callerOf(db: DatabaseSync, request: IncomingMessage, now: Date) {
  const header = request.headers.authorization ?? '';
  const token = /^Bearer (\S+)$/.exec(header)?.[1];
  const session = token === undefined ? null : sessionOfToken(db, token, now);
  if (session === null) throw new Refusal(401, 'Sign in again');
  return session;
}

function emailOf(body: JsonObject): string {
  const raw = body['email'];
  const email = typeof raw === 'string' ? normaliseEmail(raw) : null;
  if (email === null) throw new Refusal(400, 'Enter a valid email address');
  return email;
}

function deviceNameOf(body: JsonObject): string {
  const raw = body['deviceName'];
  const name = typeof raw === 'string' ? raw.trim() : '';
  const printable = !/\p{Cc}/u.test(name);
  if (name === '' || name.length > longestDeviceName || !printable) {
    throw new Refusal(
      400,
      `Give the device a name of up to ${String(longestDeviceName)} characters`,
    );
  }
  return name;
}

const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function clientIpOf(request: IncomingMessage): string {
  const peer = request.socket.remoteAddress ?? '';
  const forwarded = request.headers['x-real-ip'];
  if (loopbackAddresses.has(peer) && typeof forwarded === 'string') {
    const given = forwarded.trim();
    if (isIP(given) !== 0) return rateLimitBucketOf(given);
  }
  return rateLimitBucketOf(peer);
}

async function jsonBodyOf(request: IncomingMessage): Promise<JsonObject> {
  const declared = Number(request.headers['content-length'] ?? '0');
  if (declared > largestBodyBytes) throw new Refusal(413, 'The body is too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const part = chunk as Buffer;
    size += part.length;
    if (size > largestBodyBytes) throw new Refusal(413, 'The body is too large');
    chunks.push(part);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Refusal(400, 'The body must be a JSON object');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Refusal(400, 'The body must be a JSON object');
  }
  return parsed as JsonObject;
}

function pathOf(target: string): string {
  const query = target.indexOf('?');
  return query === -1 ? target : target.slice(0, query);
}

function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0] ?? text;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}
