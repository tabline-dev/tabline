import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  type Card,
  createCard,
  databasePath,
  ensureProject,
  getSession,
  openDatabase,
  recordCardContext,
  recordSession,
  type Session,
} from '@tracker/core';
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

export function inDatabase<T>(sandbox: Sandbox, use: (db: DatabaseSync) => T): T {
  const db = openDatabase(databasePath(sandbox.home));
  try {
    return use(db);
  } finally {
    db.close();
  }
}

export function sessionIn(sandbox: Sandbox, sessionId: string): Session {
  return inDatabase(sandbox, (db) => getSession(db, sessionId));
}

export function createCardIn(sandbox: Sandbox, title: string, items: readonly string[] = []): Card {
  return inDatabase(sandbox, (db) =>
    createCard(db, {
      projectId: ensureProject(db, sandbox.project).id,
      title,
      createdBy: 'user',
      items,
    }),
  );
}

export function startSessionOnCardIn(sandbox: Sandbox, sessionId: string, cardId: number): Session {
  return inDatabase(sandbox, (db) => {
    recordSession(db, {
      id: sessionId,
      projectId: ensureProject(db, sandbox.project).id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: cardId,
      cwd: sandbox.project,
    });
    return recordCardContext(db, sessionId, cardId);
  });
}

export function takeCardOnS1(sandbox: Sandbox, env: NodeJS.ProcessEnv): void {
  createCardIn(sandbox, 'Fix login');
  sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
    env: { ...env, TABLINE_CARD_ID: '1' },
  });
}

export function clearInto(
  sandbox: Sandbox,
  env: NodeJS.ProcessEnv,
  options: { readonly source?: string } = {},
) {
  sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env });
  return sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
    env,
    overrides: options.source === undefined ? {} : { source: options.source },
  });
}
