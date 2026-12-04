import type { DatabaseSync } from 'node:sqlite';
import {
  bindTelegramBot,
  getSession,
  inTransaction,
  releaseTelegramBotOfSession,
  replaceClaudeArgs,
  type TelegramBot,
  telegramBotOfSession,
  telegramBotWithId,
} from '@tracker/core';
import { hasTelegramChannel, withoutTelegramChannel } from './telegram-channel.ts';

function dropTelegramChannel(db: DatabaseSync, sessionId: string): void {
  const { claudeArgs } = getSession(db, sessionId);
  if (claudeArgs !== null && hasTelegramChannel(claudeArgs)) {
    replaceClaudeArgs(db, sessionId, withoutTelegramChannel(claudeArgs));
  }
}

export function releaseSessionBot(
  db: DatabaseSync,
  sessionId: string,
  telegramBotId: string,
): TelegramBot | null {
  return inTransaction(db, () => {
    const bound = telegramBotOfSession(db, sessionId);
    if (bound !== null && bound.telegramBotId !== telegramBotId) return null;
    const released = bound === null ? null : releaseTelegramBotOfSession(db, sessionId);
    dropTelegramChannel(db, sessionId);
    return released;
  });
}

export function bindLaunchedBot(
  db: DatabaseSync,
  telegramBotId: string,
  sessionId: string,
  launchName: string | null,
  isPredecessor: (holderId: string) => boolean,
): TelegramBot | null {
  return inTransaction(db, () => {
    const holderId = telegramBotWithId(db, telegramBotId)?.sessionId ?? null;
    const predecessorId =
      holderId !== null && holderId !== sessionId && isPredecessor(holderId) ? holderId : null;
    const bound = bindTelegramBot(db, telegramBotId, sessionId, { predecessorId, launchName });
    if (bound !== null && predecessorId !== null) dropTelegramChannel(db, predecessorId);
    return bound;
  });
}
