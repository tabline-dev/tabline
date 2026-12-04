import type { DatabaseSync } from 'node:sqlite';
import {
  getSession,
  inTransaction,
  releaseTelegramBotOfSession,
  replaceClaudeArgs,
  type TelegramBot,
} from '@tracker/core';
import { hasTelegramChannel, withoutTelegramChannel } from './telegram-channel.ts';

export function releaseSessionBot(
  db: DatabaseSync,
  sessionId: string,
  ranWithBoardBot = false,
): TelegramBot | null {
  return inTransaction(db, () => {
    const released = releaseTelegramBotOfSession(db, sessionId);
    if (released === null && !ranWithBoardBot) return null;
    const { claudeArgs } = getSession(db, sessionId);
    if (claudeArgs !== null && hasTelegramChannel(claudeArgs)) {
      replaceClaudeArgs(db, sessionId, withoutTelegramChannel(claudeArgs));
    }
    return released;
  });
}
