import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { databasePath, getSession, openDatabase, type Session } from '@tracker/core';
import type { Sandbox } from './sandbox.ts';

export const fixtureDir = fileURLToPath(new URL('./fixtures/hooks/', import.meta.url));

export function fixtureNames(): string[] {
  return readdirSync(fixtureDir).filter((file) => file.endsWith('.json'));
}

export function hookInput(fixture: string, overrides: Record<string, unknown>): string {
  const recorded: unknown = JSON.parse(readFileSync(join(fixtureDir, `${fixture}.json`), 'utf8'));
  if (typeof recorded !== 'object' || recorded === null) {
    throw new TypeError(`Fixture ${fixture} is not a JSON object`);
  }
  return JSON.stringify({ ...recorded, ...overrides });
}

export function sendHook(
  sandbox: Sandbox,
  event: string,
  fixture: string,
  sessionId: string,
  extra: { readonly overrides?: Record<string, unknown>; readonly env?: NodeJS.ProcessEnv } = {},
) {
  return sandbox.run(['hook', event], {
    stdin: hookInput(fixture, { session_id: sessionId, cwd: sandbox.project, ...extra.overrides }),
    env: extra.env ?? {},
  });
}

export function recordedSessionId(fixture: string): string {
  const recorded: unknown = JSON.parse(readFileSync(join(fixtureDir, `${fixture}.json`), 'utf8'));
  if (typeof recorded === 'object' && recorded !== null && 'session_id' in recorded) {
    if (typeof recorded.session_id === 'string') return recorded.session_id;
  }
  throw new TypeError(`Fixture ${fixture} has no session_id`);
}

export function contextOf(stdout: string): string {
  const output: unknown = JSON.parse(stdout);
  if (typeof output === 'object' && output !== null && 'hookSpecificOutput' in output) {
    const specific: unknown = output.hookSpecificOutput;
    if (
      typeof specific === 'object' &&
      specific !== null &&
      'additionalContext' in specific &&
      typeof specific.additionalContext === 'string'
    ) {
      return specific.additionalContext;
    }
  }
  throw new TypeError(`No additionalContext in ${stdout}`);
}

export function sessionIn(sandbox: Sandbox, sessionId: string): Session {
  const db = openDatabase(databasePath(sandbox.home));
  try {
    return getSession(db, sessionId);
  } finally {
    db.close();
  }
}
