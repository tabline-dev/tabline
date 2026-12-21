import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function trackerHome(env: NodeJS.ProcessEnv = process.env): string {
  const override = env['TABLINE_HOME'];
  return override !== undefined && override !== '' ? override : join(homedir(), '.tabline');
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

function realPathOrNull(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

export function folderContains(folder: string, path: string): boolean {
  const realFolder = realPathOrNull(folder);
  const realPath = realPathOrNull(path);
  if (realFolder === null || realPath === null) return false;
  const inside = relative(realFolder, realPath);
  return (
    inside === '' || (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside))
  );
}
