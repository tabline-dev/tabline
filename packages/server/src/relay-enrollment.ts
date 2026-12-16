import { generateKeyPairSync } from 'node:crypto';
import { InvalidRelayAddress, RelayEnrollmentFailed, type RemoteConfig } from '@tracker/core';

const enrollPath = '/_relay/enroll';

const loopbackHosts: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function relayOriginOf(typed: string): string {
  let url: URL;
  try {
    url = new URL(typed.includes('://') ? typed : `https://${typed}`);
  } catch {
    throw new InvalidRelayAddress(
      `Expected a relay URL such as https://tracker.example, got ${typed}`,
    );
  }
  const local = url.protocol === 'http:' && loopbackHosts.has(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    throw new InvalidRelayAddress(`The relay URL must start with https://, got ${typed}`);
  }
  return url.origin;
}

export interface Enrollment {
  readonly config: RemoteConfig;
  readonly host: string;
}

export async function enrollBoard(
  relayUrl: string,
  secret: string,
  signal?: AbortSignal,
): Promise<Enrollment> {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const host = await registerKey(relayUrl, secret, publicPem, signal);
  return {
    host,
    config: {
      relayUrl,
      privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      publicKey: publicPem,
      enabled: true,
    },
  };
}

async function registerKey(
  relayUrl: string,
  secret: string,
  publicKey: string,
  signal: AbortSignal | undefined,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${relayUrl}${enrollPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret, publicKey }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw new RelayEnrollmentFailed(`Could not reach the relay at ${relayUrl}: ${causeOf(error)}`);
  }
  const answer: unknown = await response.json().catch(() => null);
  if (response.status === 403) {
    throw new RelayEnrollmentFailed('The relay refused the enrollment secret');
  }
  const host = fieldOf(answer, 'host');
  if (!response.ok || host === null) {
    const reason = fieldOf(answer, 'error') ?? 'no explanation';
    throw new RelayEnrollmentFailed(`The relay answered ${String(response.status)}: ${reason}`);
  }
  return host;
}

function fieldOf(answer: unknown, field: string): string | null {
  if (typeof answer !== 'object' || answer === null || !(field in answer)) return null;
  const value: unknown = (answer as Readonly<Record<string, unknown>>)[field];
  return typeof value === 'string' ? value : null;
}

function causeOf(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof Error) return cause.message;
  return error instanceof Error ? error.message : String(error);
}
