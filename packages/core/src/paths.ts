import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

export function trackerHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env['TRK_HOME'];
  return override !== undefined && override !== '' ? override : join(homedir(), '.tracker');
}

export function databasePath(home: string): string {
  return join(home, 'tracker.db');
}

export function errorLogPath(home: string): string {
  return join(home, 'errors.log');
}

export function tokenPath(home: string): string {
  return join(home, 'token');
}

export function telegramFolder(home: string): string {
  return join(home, 'telegram');
}

export function telegramAccountPath(home: string): string {
  return join(telegramFolder(home), 'account.session');
}

export function telegramBotsFolder(home: string): string {
  return join(telegramFolder(home), 'bots');
}

export function telegramBotFolder(home: string, telegramBotId: string): string {
  return join(telegramBotsFolder(home), telegramBotId);
}

export function telegramBotIdOfFolder(home: string, folder: string): string | null {
  if (folder === '') return null;
  const resolved = resolve(folder);
  if (dirname(resolved) !== resolve(telegramBotsFolder(home))) return null;
  const telegramBotId = basename(resolved);
  return /^[0-9]+$/.test(telegramBotId) ? telegramBotId : null;
}

export function attachmentsFolder(home: string): string {
  return join(home, 'attachments');
}

export function cardAttachmentsFolder(home: string, cardId: number): string {
  return join(attachmentsFolder(home), String(cardId));
}
