import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowedChatsOf, writeBotFolder } from '../../src/telegram/bot-folder.ts';
import { tempFolder } from '../temp-folder.ts';

const token = `7000000001:${'A'.repeat(35)}`;

function modeOf(path: string): number {
  return statSync(path).mode & 0o777;
}

describe('writeBotFolder', () => {
  it('writes the token and an allowlist of the user into a private folder named by the bot id', () => {
    const home = tempFolder('tabline-bot-folder-');
    const folder = writeBotFolder(home, { telegramBotId: '7000000001', token }, '777000123');
    expect(folder).toBe(join(home, 'telegram', 'bots', '7000000001'));
    expect(modeOf(folder)).toBe(0o700);
    expect(readFileSync(join(folder, '.env'), 'utf8')).toBe(`TELEGRAM_BOT_TOKEN=${token}`);
    expect(modeOf(join(folder, '.env'))).toBe(0o600);
    expect(readFileSync(join(folder, 'access.json'), 'utf8')).toBe(
      '{"dmPolicy":"allowlist","allowFrom":["777000123"],"groups":{}}',
    );
    expect(modeOf(join(folder, 'access.json'))).toBe(0o600);
  });

  it('rewrites both files and tightens their modes when the folder already exists', () => {
    const home = tempFolder('tabline-bot-folder-');
    const folder = writeBotFolder(home, { telegramBotId: '7000000001', token }, '1');
    writeFileSync(join(folder, 'access.json'), '{}', { mode: 0o644 });
    writeBotFolder(home, { telegramBotId: '7000000001', token }, '2');
    expect(readFileSync(join(folder, 'access.json'), 'utf8')).toBe(
      '{"dmPolicy":"allowlist","allowFrom":["2"],"groups":{}}',
    );
    expect(modeOf(join(folder, 'access.json'))).toBe(0o600);
  });
});

describe('allowedChatsOf', () => {
  it('reads the users the bot may talk to from its access list', () => {
    const home = tempFolder('tabline-bot-folder-');
    const folder = writeBotFolder(home, { telegramBotId: '7000000001', token }, '777000123');
    expect(allowedChatsOf(home, '7000000001')).toEqual(['777000123']);
    writeFileSync(join(folder, 'access.json'), '{"allowFrom":["1","",2,"3"]}');
    expect(allowedChatsOf(home, '7000000001')).toEqual(['1', '3']);
  });

  it('finds no one for a bot without a readable access list', () => {
    const home = tempFolder('tabline-bot-folder-');
    expect(allowedChatsOf(home, '7000000001')).toEqual([]);
    const folder = writeBotFolder(home, { telegramBotId: '7000000001', token }, '1');
    writeFileSync(join(folder, 'access.json'), 'not json');
    expect(allowedChatsOf(home, '7000000001')).toEqual([]);
  });
});
