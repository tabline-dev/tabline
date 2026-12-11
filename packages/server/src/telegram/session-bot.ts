import { basename } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  bindTelegramBot,
  getCard,
  getProject,
  getSession,
  inTransaction,
  moveTelegramBotToSession,
  releaseTelegramBotOfSession,
  replaceClaudeArgs,
  type Session,
  type TelegramBot,
  type TelegramBotMove,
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

export function moveBotToSession(
  db: DatabaseSync,
  telegramBotId: string,
  sessionId: string,
  expectedHolderId: string | null,
): TelegramBotMove {
  return inTransaction(db, () => {
    const move = moveTelegramBotToSession(db, telegramBotId, sessionId, expectedHolderId);
    if (move.kind === 'moved' && expectedHolderId !== null && expectedHolderId !== sessionId) {
      dropTelegramChannel(db, expectedHolderId);
    }
    return move;
  });
}

export interface BotNameSources {
  readonly cardTitle: string | null;
  readonly sessionTitle: string | null;
  readonly folder: string;
}

export function botDisplayNameOf(sources: BotNameSources): string {
  const cardTitle = sources.cardTitle?.trim() ?? '';
  if (cardTitle !== '') return cardTitle;
  const sessionTitle = sources.sessionTitle?.trim() ?? '';
  if (sessionTitle !== '') return sessionTitle;
  return basename(sources.folder);
}

export function botDisplayNameOfSession(
  db: DatabaseSync,
  session: Session,
  cardId: number | null = session.cardId,
): string {
  return botDisplayNameOf({
    cardTitle: cardId === null ? null : getCard(db, cardId).title,
    sessionTitle: session.title,
    folder: session.cwd ?? getProject(db, session.projectId).path,
  });
}

export function botSessionNameOf(db: DatabaseSync, sessionId: string): string | null {
  try {
    return botDisplayNameOfSession(db, getSession(db, sessionId));
  } catch {
    return null;
  }
}
