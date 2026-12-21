import type { DatabaseSync } from 'node:sqlite';
import { cardOfSession, databasePath, openDatabase, trackerHome, userAuthor } from '@tracker/core';
import { parsePositiveInteger } from './args.ts';
import { UsageError } from './errors.ts';
import type { Io } from './io.ts';

export interface Context {
  readonly db: DatabaseSync;
  readonly io: Io;
  readonly sessionId: string | null;
}

export function openContext(io: Io): Context {
  const sessionId = io.env['TABLINE_SESSION_ID'];
  return {
    db: openDatabase(databasePath(trackerHome(io.env))),
    io,
    sessionId: sessionId === undefined || sessionId === '' ? null : sessionId,
  };
}

export function authorOf(context: Context): string {
  return context.sessionId ?? userAuthor;
}

export function requireSessionId(context: Context): string {
  if (context.sessionId === null) {
    throw new UsageError(
      'This shell is not a tracked Claude Code session (TABLINE_SESSION_ID is not set). Pass a card id explicitly.',
    );
  }
  return context.sessionId;
}

export function resolveCardId(
  context: Context,
  explicit: string | undefined,
  usage: string,
): number {
  if (explicit !== undefined) return parsePositiveInteger(explicit, 'a card id', usage);
  return cardOfSession(context.db, requireSessionId(context)).id;
}
