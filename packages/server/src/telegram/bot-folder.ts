import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type TelegramBot, telegramBotFolder } from '@tracker/core';

export function writeBotFolder(
  home: string,
  bot: Pick<TelegramBot, 'telegramBotId' | 'token'>,
  userId: string,
): string {
  const folder = telegramBotFolder(home, bot.telegramBotId);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  writePrivateFile(join(folder, '.env'), `TELEGRAM_BOT_TOKEN=${bot.token}`);
  writePrivateFile(
    join(folder, 'access.json'),
    JSON.stringify({ dmPolicy: 'allowlist', allowFrom: [userId], groups: {} }),
  );
  return folder;
}

function writePrivateFile(path: string, content: string): void {
  const draft = `${path}.${String(process.pid)}.draft`;
  writeFileSync(draft, content, { mode: 0o600 });
  chmodSync(draft, 0o600);
  renameSync(draft, path);
}

export function allowedChatsOf(home: string, telegramBotId: string): string[] {
  let access: unknown;
  try {
    access = JSON.parse(
      readFileSync(join(telegramBotFolder(home, telegramBotId), 'access.json'), 'utf8'),
    );
  } catch {
    return [];
  }
  if (typeof access !== 'object' || access === null || !('allowFrom' in access)) return [];
  const { allowFrom } = access;
  if (!Array.isArray(allowFrom)) return [];
  return allowFrom.filter((chat): chat is string => typeof chat === 'string' && chat !== '');
}
