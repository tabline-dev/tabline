import { createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  accountById,
  entitlementPayloadOf,
  normaliseEmail,
  planOf,
  signInAccount,
} from './accounts.ts';
import { rateLimitBucketOf, wideBucketOf } from './address-buckets.ts';
import { defaultSiteOrigins, type Plan } from './cloud-options.ts';
import { openCloudDatabase } from './database.ts';
import {
  createDeviceSession,
  revokeDeviceSession,
  sessionOfToken,
  sessionsOfAccount,
} from './device-sessions.ts';
import { signEntitlement } from './entitlement-signing.ts';
import { escapeHtml, legalPageHtml, type PageValues } from './legal-pages.ts';
import { type Mailer, signInCodeMessage } from './mailer.ts';
import type { Npd } from './npd.ts';
import { createOrderLocks } from './order-locks.ts';
import { createOwnerAlerts } from './owner-alerts.ts';
import { createPayments, isTransient } from './payments.ts';
import { createReceipts } from './receipts.ts';
import { Refusal } from './refusal.ts';
import { createReminders } from './reminders.ts';
import {
  type ClientBuckets,
  codeHasherOf,
  defaultNewAddressCodesPerHour,
  issueSignInCode,
  redeemSignInCode,
} from './sign-in-codes.ts';
import {
  defaultNewWaitlistEntriesPerHour,
  joinWaitlist,
  waitlistPlans,
  waitlistSources,
} from './waitlist.ts';
import { type YooKassa, yookassaIdPattern } from './yookassa.ts';
import { isYooKassaAddress } from './yookassa-addresses.ts';

export interface CloudServerOptions {
  readonly host: string;
  readonly port: number;
  readonly stateDir: string;
  readonly trialDays: number;
  readonly newAddressCodesPerHour?: number;
  readonly newWaitlistEntriesPerHour?: number;
  readonly signingKey: KeyObject;
  readonly mailer: Mailer;
  readonly now?: () => Date;
  readonly log?: (line: string) => void;
  readonly publicUrl: string;
  readonly plans: readonly Plan[];
  readonly yookassa?: YooKassa | null;
  readonly yookassaTest?: boolean;
  readonly npd?: Npd | null;
  readonly ownerEmail?: string | null;
  readonly ownerName?: string | null;
  readonly ownerInn?: string | null;
  readonly pagesDir?: string;
  readonly scheduleTicks?: boolean;
  readonly siteOrigins?: readonly string[];
}

export interface RunningCloud {
  readonly url: string;
  readonly reconcilePayments: () => Promise<void>;
  readonly issueReceipts: () => Promise<void>;
  readonly sendReminders: () => Promise<void>;
  readonly alertOwner: () => Promise<void>;
  readonly close: () => Promise<void>;
}

type JsonObject = Readonly<Record<string, unknown>>;

interface WaitlistAnswer extends JsonObject {
  readonly joined: true;
  readonly email: string;
  readonly plan: string;
}

const largestBodyBytes = 16 * 1024;
const longestDeviceName = 100;
const wrongCode = 'The code is wrong or has expired';
const sessionPath = /^\/v1\/sessions\/(\d{1,15})$/;
const waitlistPath = '/v1/waitlist';

export async function startCloud(options: CloudServerOptions): Promise<RunningCloud> {
  const db = openCloudDatabase(options.stateDir);
  const now = options.now ?? (() => new Date());
  const log = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const hashCode = codeHasherOf(options.signingKey);
  const publicKeyPem = createPublicKey(options.signingKey)
    .export({ type: 'spki', format: 'pem' })
    .toString();
  const locks = createOrderLocks();
  const npd = options.npd ?? null;
  const receiptsEnabled = npd !== null && options.yookassaTest !== true;
  const issueReceipts =
    npd === null || !receiptsEnabled
      ? () => Promise.resolve()
      : createReceipts({ db, npd, mailer: options.mailer, now, log, locks });
  const sendReminders = createReminders({ db, mailer: options.mailer, now, log });
  let signInCapHitAt: number | null = null;
  const alertOwner = createOwnerAlerts({
    db,
    mailer: options.mailer,
    ownerEmail: options.ownerEmail ?? null,
    receiptsEnabled,
    now,
    log,
    signInCapHitAt: () => signInCapHitAt,
    newAddressCodesPerHour: options.newAddressCodesPerHour ?? defaultNewAddressCodesPerHour,
  });
  const payments = createPayments({
    db,
    kassa: options.yookassa ?? null,
    yookassaTest: options.yookassaTest ?? false,
    receiptsEnabled,
    plans: options.plans,
    publicUrl: options.publicUrl,
    mailer: options.mailer,
    now,
    log,
    locks,
  });

  let cloudLimitToldUntil = 0;
  const pageValues: PageValues = {
    OWNER_NAME: options.ownerName ?? '',
    OWNER_INN: options.ownerInn ?? '',
    OWNER_EMAIL: options.ownerEmail ?? '',
    SITE_URL: options.publicUrl,
  };
  const sendLegalPage = (response: ServerResponse, name: string): void => {
    let markdown: string;
    try {
      markdown = readFileSync(
        join(options.pagesDir ?? '/etc/tracker-cloud/pages', `${name}.md`),
        'utf8',
      );
    } catch {
      sendHtml(response, 404, legalPageHtml('# Страница ещё не опубликована', pageValues));
      return;
    }
    sendHtml(response, 200, legalPageHtml(markdown, pageValues));
  };
  const newAddressCodesPerHour = options.newAddressCodesPerHour ?? defaultNewAddressCodesPerHour;
  const siteOrigins = options.siteOrigins ?? defaultSiteOrigins;
  const newWaitlistEntriesPerHour =
    options.newWaitlistEntriesPerHour ?? defaultNewWaitlistEntriesPerHour;
  let waitlistLimitToldUntil = 0;
  const allowedOriginOf = (request: IncomingMessage): string | null => {
    const origin = request.headers.origin;
    return origin !== undefined && siteOrigins.includes(origin) ? origin : null;
  };
  const corsHeadersOf = (request: IncomingMessage): Readonly<Record<string, string>> => {
    const origin = allowedOriginOf(request);
    return origin === null
      ? { vary: 'Origin' }
      : { 'access-control-allow-origin': origin, vary: 'Origin' };
  };

  const joinWaitlistFrom = async (request: IncomingMessage): Promise<WaitlistAnswer> => {
    if (request.headers.origin !== undefined && allowedOriginOf(request) === null) {
      request.resume();
      throw new Refusal(403, 'This site may not sign up for the waitlist');
    }
    const fromPlainForm = isPlainForm(request);
    const body = fromPlainForm ? await formBodyOf(request) : await jsonBodyOf(request);
    const email = emailOf(body);
    const plan = waitlistPlans.find((candidate) => candidate === body['plan']);
    if (plan === undefined) throw new Refusal(400, 'Choose the pro or the team plan');
    const source = waitlistSources.find((candidate) => candidate === body['source']);
    if (source === undefined) throw new Refusal(400, 'The source must be board or site');
    const consented = fromPlainForm ? body['consent'] === 'yes' : body['consent'] === true;
    if (!consented) throw new Refusal(400, 'Agree to the consent text to join the waitlist');
    const at = now();
    const outcome = joinWaitlist(db, {
      email,
      plan,
      source,
      ...clientBucketsOf(request),
      now: at,
      newEntriesPerHour: newWaitlistEntriesPerHour,
    });
    if (outcome === 'limited') {
      throw new Refusal(429, 'Too many sign-ups from this network; try later');
    }
    if (outcome === 'cloud_limited') {
      if (at.getTime() >= waitlistLimitToldUntil) {
        waitlistLimitToldUntil = at.getTime() + 60 * 60 * 1000;
        log(
          `tracker-cloud: OWNER ACTION the cloud took ${String(newWaitlistEntriesPerHour)} new waitlist entries in the last hour and stopped taking more; check for abuse`,
        );
      }
      throw new Refusal(429, 'Too many sign-ups right now; try later');
    }
    return { joined: true, email, plan };
  };

  const answerWaitlistForm = (request: IncomingMessage, response: ServerResponse): void => {
    const backTo = allowedOriginOf(request) ?? siteOrigins[0] ?? null;
    joinWaitlistFrom(request).then(
      (joined) => {
        sendHtml(
          response,
          200,
          waitlistPage(
            'You’re on the list',
            `We will write to ${joined.email} when ${joined.plan === 'pro' ? 'Pro' : 'Team'} opens.`,
            backTo,
          ),
        );
      },
      (error: unknown) => {
        if (error instanceof Refusal) {
          sendHtml(response, error.status, waitlistPage('Not signed up', error.message, backTo));
          return;
        }
        log(`tracker-cloud: POST ${waitlistPath} failed: ${messageOf(error)}`);
        sendHtml(response, 500, waitlistPage('Not signed up', 'Something went wrong', backTo));
      },
    );
  };

  const requestCode = async (request: IncomingMessage): Promise<JsonObject> => {
    const body = await jsonBodyOf(request);
    const email = emailOf(body);
    const at = now();
    const issued = issueSignInCode(db, hashCode, {
      email,
      ...clientBucketsOf(request),
      now: at,
      newAddressCodesPerHour,
    });
    if (issued.kind === 'issued') {
      options.mailer.send(signInCodeMessage(email, issued.code)).catch((error: unknown) => {
        log(`tracker-cloud: a sign-in email was not sent: ${messageOf(error)}`);
      });
    } else if (issued.kind === 'cloud_limited' && at.getTime() >= cloudLimitToldUntil) {
      cloudLimitToldUntil = at.getTime() + 60 * 60 * 1000;
      signInCapHitAt = at.getTime();
      log(
        `tracker-cloud: OWNER ACTION the cloud sent ${String(newAddressCodesPerHour)} sign-in emails to new addresses in the last hour and stopped sending more to new addresses; check for abuse`,
      );
    }
    return { sent: true };
  };

  const verifyCode = async (request: IncomingMessage): Promise<JsonObject> => {
    const body = await jsonBodyOf(request);
    const email = emailOf(body);
    const code = typeof body['code'] === 'string' ? body['code'].trim() : '';
    const deviceName = deviceNameOf(body);
    const at = now();
    const attempt = { email, code, ...clientBucketsOf(request), now: at };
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
      payments: payments.paymentsOf(account.id),
      plans: options.plans.map(({ id, months, price }) => ({ id, months, price })),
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

  const startPayment = async (request: IncomingMessage): Promise<JsonObject> => {
    const body = await jsonBodyOf(request);
    const caller = callerOf(db, request, now());
    return { confirmationUrl: await payments.startPayment(caller.accountId, body['planId']) };
  };

  const yookassaNotification = async (request: IncomingMessage): Promise<JsonObject> => {
    if (!isYooKassaAddress(clientAddressOf(request))) {
      request.resume();
      throw new Refusal(403, 'Forbidden');
    }
    const body = await jsonBodyOf(request);
    const event = body['event'];
    const subject = body['object'];
    const id =
      typeof subject === 'object' && subject !== null && 'id' in subject ? subject.id : undefined;
    if (typeof event !== 'string' || typeof id !== 'string' || !yookassaIdPattern.test(id)) {
      throw new Refusal(400, 'Not a YooKassa notification');
    }
    try {
      if (event === 'refund.succeeded') await payments.refundChanged(id);
      else if (event.startsWith('payment.')) await payments.paymentChanged(id);
    } catch (error) {
      if (!isTransient(error)) throw error;
      log(`tracker-cloud: notification for ${id} must be retried: ${messageOf(error)}`);
      throw new Refusal(503, 'Try again later');
    }
    return {};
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
      '/v1/payments': { POST: () => startPayment(request) },
      '/v1/yookassa/notifications': { POST: () => yookassaNotification(request) },
      [waitlistPath]: { POST: () => joinWaitlistFrom(request) },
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
    if (pathOf(request.url ?? '/') === '/paid' && request.method === 'GET') {
      request.resume();
      sendPaidPage(response);
      return;
    }
    const legalPage = legalPages.get(pathOf(request.url ?? '/'));
    if (legalPage !== undefined && request.method === 'GET') {
      request.resume();
      sendLegalPage(response, legalPage);
      return;
    }
    const isWaitlist = pathOf(request.url ?? '/') === waitlistPath;
    if (isWaitlist && request.method === 'OPTIONS') {
      request.resume();
      sendPreflight(response, allowedOriginOf(request) !== null, corsHeadersOf(request));
      return;
    }
    if (isWaitlist && request.method === 'POST' && isPlainForm(request)) {
      answerWaitlistForm(request, response);
      return;
    }
    const extraHeaders = isWaitlist ? corsHeadersOf(request) : {};
    answer(request).then(
      (body) => {
        sendJson(response, 200, body, extraHeaders);
      },
      (error: unknown) => {
        if (error instanceof Refusal) {
          if (error.status === 413) response.setHeader('connection', 'close');
          sendJson(response, error.status, { error: error.message }, extraHeaders);
          return;
        }
        log(
          `tracker-cloud: ${request.method ?? 'GET'} ${pathOf(request.url ?? '/')} failed: ${messageOf(error)}`,
        );
        sendJson(response, 500, { error: 'Something went wrong' }, extraHeaders);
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
  const ticks =
    options.scheduleTicks === false
      ? []
      : [
          every(5 * 60 * 1000, payments.reconcile, log),
          every(60 * 1000, issueReceipts, log),
          every(60 * 60 * 1000, sendReminders, log),
          every(60 * 60 * 1000, alertOwner, log),
        ];
  return {
    url: `http://${shownHost}:${String(address.port)}`,
    reconcilePayments: payments.reconcile,
    issueReceipts,
    sendReminders,
    alertOwner,
    close: () =>
      new Promise<void>((resolve) => {
        for (const tick of ticks) clearInterval(tick);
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

function clientAddressOf(request: IncomingMessage): string {
  const peer = request.socket.remoteAddress ?? '';
  const forwarded = request.headers['x-real-ip'];
  if (loopbackAddresses.has(peer) && typeof forwarded === 'string') {
    const given = forwarded.trim();
    if (isIP(given) !== 0) return given;
  }
  return peer;
}

function clientBucketsOf(request: IncomingMessage): ClientBuckets {
  const address = clientAddressOf(request);
  return { ip: rateLimitBucketOf(address), wideIp: wideBucketOf(address) };
}

function every(
  intervalMs: number,
  work: () => Promise<void>,
  log: (line: string) => void,
): NodeJS.Timeout {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    work()
      .catch((error: unknown) => {
        log(`tracker-cloud: a scheduled task failed: ${messageOf(error)}`);
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  return timer;
}

const paidPage = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tabline</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem;text-align:center}</style>
</head>
<body>
<h1>Оплата принята, вернитесь в Tabline</h1>
<p>Срок Pro обновится в Tabline в течение нескольких минут.</p>
</body>
</html>
`;

const legalPages = new Map([
  ['/offer', 'offer'],
  ['/privacy', 'privacy'],
]);

function sendHtml(response: ServerResponse, status: number, html: string): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-cache',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    'x-content-type-options': 'nosniff',
  });
  response.end(html);
}

function sendPaidPage(response: ServerResponse): void {
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    'x-content-type-options': 'nosniff',
  });
  response.end(paidPage);
}

function isPlainForm(request: IncomingMessage): boolean {
  return (request.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded');
}

function sendPreflight(
  response: ServerResponse,
  allowed: boolean,
  corsHeaders: Readonly<Record<string, string>>,
): void {
  response.writeHead(204, {
    ...corsHeaders,
    ...(allowed
      ? {
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
        }
      : {}),
  });
  response.end();
}

function waitlistPage(title: string, message: string, backTo: string | null): string {
  const back =
    backTo === null ? '' : `<p><a href="${escapeHtml(backTo)}/#pricing">Back to Tabline</a></p>\n`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tabline</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem;text-align:center}</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
${back}</body>
</html>
`;
}

async function bodyTextOf(request: IncomingMessage): Promise<string> {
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
  return Buffer.concat(chunks).toString('utf8');
}

async function formBodyOf(request: IncomingMessage): Promise<JsonObject> {
  return Object.fromEntries(new URLSearchParams(await bodyTextOf(request)));
}

async function jsonBodyOf(request: IncomingMessage): Promise<JsonObject> {
  const text = await bodyTextOf(request);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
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

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Readonly<Record<string, string>> = {},
): void {
  response.writeHead(status, {
    ...extraHeaders,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}
