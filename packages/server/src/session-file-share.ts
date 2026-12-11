import { accessSync, constants, realpathSync } from 'node:fs';
import { basename } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  addNote,
  fileSizeText,
  getSession,
  inTransaction,
  offerSessionFile,
  type SessionFile,
  SharedFileUnreadable,
  sessionFilesOf,
  sharedFileNoteBody,
  telegramBotOfSession,
} from '@tracker/core';
import { regularFileSizeOf } from './session-file-api.ts';
import { type BotApi, botUploadLimitBytes, botUploadLimitText } from './telegram/bot-api.ts';
import { allowedChatsOf } from './telegram/bot-folder.ts';

export interface ShareRequest {
  readonly sessionId: string;
  readonly path: string;
  readonly title: string | null;
}

export type TelegramDelivery =
  | { readonly kind: 'no-bot' }
  | { readonly kind: 'sent' }
  | { readonly kind: 'not-sent'; readonly reason: string };

export interface SharedFile {
  readonly file: SessionFile;
  readonly cardId: number | null;
  readonly telegram: TelegramDelivery;
}

export async function shareSessionFile(
  db: DatabaseSync,
  home: string,
  request: ShareRequest,
  botApi: BotApi,
): Promise<SharedFile> {
  const size = readableFileSizeOf(request.path);
  const title = request.title?.trim() === '' ? null : request.title;
  const shownTitle = title ?? basename(request.path);
  const { file, cardId } = inTransaction(db, () => {
    const card = getSession(db, request.sessionId).cardId;
    const earlier = sessionFilesOf(db, request.sessionId).find(
      (known) => known.path === request.path,
    );
    const offered = offerSessionFile(db, request.sessionId, request.path, title);
    const isNewOffer =
      earlier === undefined || earlier.offeredAt === null || earlier.title !== title;
    if (card !== null && isNewOffer) {
      addNote(db, card, request.sessionId, sharedFileNoteBody(shownTitle, offered.id));
    }
    return { file: offered, cardId: card };
  });
  const telegram = await deliverToTelegram(db, home, request, shownTitle, size, botApi);
  return { file, cardId, telegram };
}

function readableFileSizeOf(path: string): number {
  try {
    accessSync(path, constants.R_OK);
    const size = regularFileSizeOf(realpathSync(path));
    if (size !== null) return size;
  } catch {
    throw new SharedFileUnreadable(path);
  }
  throw new SharedFileUnreadable(path);
}

export function tooLargeForBot(size: number): string {
  return `it is ${fileSizeText(size)}, more than the ${botUploadLimitText} a Telegram bot can send`;
}

async function deliverToTelegram(
  db: DatabaseSync,
  home: string,
  request: ShareRequest,
  shownTitle: string,
  size: number,
  botApi: BotApi,
): Promise<TelegramDelivery> {
  const bot = telegramBotOfSession(db, request.sessionId);
  if (bot === null) return { kind: 'no-bot' };
  const chatId = allowedChatsOf(home, bot.telegramBotId)[0] ?? null;
  if (chatId === null) return { kind: 'not-sent', reason: 'the bot has no chat to send to' };
  try {
    if (size > botUploadLimitBytes) {
      await botApi.sendMessage(
        bot.token,
        chatId,
        `"${shownTitle}" is ${fileSizeText(size)}, more than the ${botUploadLimitText} a Telegram bot can send. Download it from the card on the board.`,
      );
      return { kind: 'not-sent', reason: tooLargeForBot(size) };
    }
    await botApi.sendDocument(bot.token, chatId, request.path, shownTitle);
    return { kind: 'sent' };
  } catch (error) {
    return { kind: 'not-sent', reason: error instanceof Error ? error.message : String(error) };
  }
}
