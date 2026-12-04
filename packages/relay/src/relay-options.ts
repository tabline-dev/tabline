import type { RelayLimits, RelayOptions } from './relay.ts';

export class RelaySettingInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export const minimumSecretLength = 32;

export function requireStrongSecret(secret: string): void {
  if (secret.length < minimumSecretLength) {
    throw new RelaySettingInvalid(
      `RELAY_ENROLL_SECRET must be at least ${String(minimumSecretLength)} characters`,
    );
  }
}

export function relayOptionsOf(env: NodeJS.ProcessEnv): RelayOptions {
  const enrollSecret = requiredText(env, 'RELAY_ENROLL_SECRET');
  requireStrongSecret(enrollSecret);
  const limits = limitsOf(env);
  return {
    host: textOf(env, 'RELAY_HOST') ?? '127.0.0.1',
    port: portOf(textOf(env, 'RELAY_PORT')),
    stateDir: textOf(env, 'RELAY_STATE_DIR') ?? '/var/lib/tracker-relay',
    enrollSecret,
    publicHost: requiredText(env, 'RELAY_PUBLIC_HOST'),
    ...(Object.keys(limits).length === 0 ? {} : { limits }),
  };
}

const largestBufferBytes = 1024 * 1024 * 1024;

function limitsOf(env: NodeJS.ProcessEnv): Partial<RelayLimits> {
  const streamBufferBytes = bytesOf(env, 'RELAY_STREAM_BUFFER_BYTES');
  const tunnelBufferBytes = bytesOf(env, 'RELAY_TUNNEL_BUFFER_BYTES');
  return {
    ...(streamBufferBytes === undefined ? {} : { streamBufferBytes }),
    ...(tunnelBufferBytes === undefined ? {} : { tunnelBufferBytes }),
  };
}

function bytesOf(env: NodeJS.ProcessEnv, name: string): number | undefined {
  const raw = textOf(env, name);
  if (raw === undefined) return undefined;
  const bytes = /^\d{1,10}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(bytes > 0 && bytes <= largestBufferBytes)) {
    throw new RelaySettingInvalid(
      `${name} must be a number of bytes from 1 to 1073741824, got ${raw}`,
    );
  }
  return bytes;
}

function textOf(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function requiredText(env: NodeJS.ProcessEnv, name: string): string {
  const value = textOf(env, name);
  if (value === undefined) throw new RelaySettingInvalid(`${name} must be set`);
  return value;
}

function portOf(raw: string | undefined): number {
  if (raw === undefined) return 4600;
  if (!/^\d{1,5}$/.test(raw) || Number(raw) > 65535) {
    throw new RelaySettingInvalid(`RELAY_PORT must be a port number, got ${raw}`);
  }
  return Number(raw);
}
