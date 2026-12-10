import type { DatabaseSync } from 'node:sqlite';
import { isTourSession } from '@tracker/core';
import { HttpError } from './http-json.ts';

export function refuseTourSession(db: DatabaseSync, sessionId: string): void {
  if (isTourSession(db, sessionId)) {
    throw new HttpError(
      409,
      'The tour session is a stand-in for Claude Code, so the board cannot restart it with Claude or give it a bot',
      'tour-session',
    );
  }
}
