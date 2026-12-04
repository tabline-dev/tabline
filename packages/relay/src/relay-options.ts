import type { RelayOptions } from './relay.ts';

export class RelaySettingInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export function relayOptionsOf(env: NodeJS.ProcessEnv): RelayOptions {
  return {
    host: textOf(env, 'RELAY_HOST') ?? '127.0.0.1',
    port: portOf(textOf(env, 'RELAY_PORT')),
    stateDir: textOf(env, 'RELAY_STATE_DIR') ?? '/var/lib/tracker-relay',
    enrollSecret: requiredText(env, 'RELAY_ENROLL_SECRET'),
    publicHost: requiredText(env, 'RELAY_PUBLIC_HOST'),
  };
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
