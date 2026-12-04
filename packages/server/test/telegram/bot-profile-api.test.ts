import { chmodSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addTelegramBot,
  countTelegramBots,
  databasePath,
  openDatabase,
  saveTelegramBotProfile,
  telegramBotProfile,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { writeTelegramAccount } from '../../src/telegram/account-file.ts';
import { avatarPath } from '../../src/telegram/bot-profile.ts';
import { startTestServer, type TestServer, tempHome } from '../harness.ts';
import { tempFolder } from '../temp-folder.ts';
import { waitFor } from '../tmux-harness.ts';
import { type FakeBotFather, fakeBotFather } from './fake-bot-father.ts';
import { fakeTelegram } from './fake-telegram.ts';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function signedInEnv(): NodeJS.ProcessEnv {
  const config = tempFolder('trk-claude-config-');
  mkdirSync(join(config, 'plugins'), { recursive: true });
  writeFileSync(
    join(config, 'plugins', 'installed_plugins.json'),
    JSON.stringify({ plugins: { 'telegram@claude-plugins-official': [{}] } }),
  );
  const bunFolder = tempFolder('trk-bun-');
  writeFileSync(join(bunFolder, 'bun'), '#!/bin/sh\n');
  chmodSync(join(bunFolder, 'bun'), 0o755);
  return {
    HOME: tempFolder('trk-user-home-'),
    PATH: bunFolder,
    CLAUDE_CONFIG_DIR: config,
    TRK_TMUX_SOCKET: `trk-test-unused-${String(process.pid)}`,
    TRK_CLAUDE: '/nonexistent/claude',
  };
}

async function board(
  home = tempHome(),
  botFather: FakeBotFather = fakeBotFather(),
  env: NodeJS.ProcessEnv = signedInEnv(),
): Promise<{ server: TestServer; botFather: FakeBotFather; env: NodeJS.ProcessEnv }> {
  writeTelegramAccount(home, {
    apiId: 12345,
    apiHash: 'hash',
    session: 'fake-session-0',
    userId: '777000123',
    username: 'ada',
    phone: null,
  });
  const server = await startTestServer({
    home,
    env,
    telegramConnector: fakeTelegram({ botFather }).connect,
  });
  return { server, botFather, env };
}

const profileBody = {
  nameTemplate: 'Claude: {session}',
  description: 'Works on your code.',
  about: 'A Claude Code session',
  commands: [{ command: 'status', description: 'Say where you are' }],
};

function uploadAvatar(server: TestServer, body: Buffer, type = 'image/png') {
  return fetch(`${server.url}/api/telegram/profile/avatar`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${server.token}`, 'content-type': type },
    body,
  });
}

describe('the bot profile API', () => {
  it('starts with the default profile and every bot up to date', async () => {
    const { server } = await board();
    expect(await server.api('GET', '/api/telegram/profile')).toEqual({
      status: 200,
      body: {
        profile: {
          nameTemplate: '{session}',
          description: '',
          about: '',
          commands: [],
          avatar: null,
        },
        queue: { state: 'up-to-date', bots: 0, waitSeconds: null, failures: [] },
      },
    });
  });

  it('saves the profile and applies it to the bots it already has', async () => {
    const { server, botFather } = await board();
    await waitFor(() => countTelegramBots(server.seed) === 1);
    const saved = await server.api('PUT', '/api/telegram/profile', profileBody);
    expect(saved).toMatchObject({
      status: 200,
      body: { profile: { ...profileBody, avatar: null } },
    });
    await waitFor(() => [...botFather.bots.values()][0]?.about === 'A Claude Code session');
    const bot = [...botFather.bots.values()][0];
    expect(bot?.description).toBe('Works on your code.');
    expect(bot?.commands).toEqual(profileBody.commands);
  });

  it('refuses a profile with problems and says which fields', async () => {
    const { server } = await board();
    const response = await server.api('PUT', '/api/telegram/profile', {
      ...profileBody,
      about: 'x'.repeat(121),
      commands: [{ command: 'Bad Command', description: 'x' }],
    });
    expect(response).toEqual({
      status: 400,
      body: {
        error: 'Fix the marked fields',
        problems: {
          about: 'At most 120 characters.',
          'commands.0.command': 'Use 1 to 32 lowercase letters, digits or underscores.',
        },
      },
    });
    expect(telegramBotProfile(server.seed).about).toBe('');
  });

  it('keeps an uploaded avatar private, serves it back and removes it', async () => {
    const { server } = await board();
    const uploaded = await uploadAvatar(server, png);
    expect(uploaded.status).toBe(200);
    expect(((await uploaded.json()) as { profile: { avatar: string } }).profile.avatar).toBe('png');
    expect(statSync(avatarPath(server.home, 'png')).mode & 0o777).toBe(0o600);
    const served = await fetch(`${server.url}/api/telegram/profile/avatar`, {
      headers: { authorization: `Bearer ${server.token}` },
    });
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await served.arrayBuffer())).toEqual(png);
    expect((await server.api('DELETE', '/api/telegram/profile/avatar')).body).toMatchObject({
      profile: { avatar: null },
    });
    expect((await server.api('GET', '/api/telegram/profile/avatar')).status).toBe(404);
  });

  it('refuses an avatar that is not a PNG or JPEG, or larger than 5 MB', async () => {
    const { server } = await board();
    const gif = await uploadAvatar(server, Buffer.from('GIF89a....'), 'image/gif');
    expect(gif.status).toBe(400);
    expect(await gif.json()).toEqual({ error: 'Choose a PNG or JPEG image.' });
    const huge = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await uploadAvatar(server, huge)).status).toBe(413);
  });

  it('applies on start what a profile saved before still has to apply', async () => {
    const home = tempHome();
    const botFather = fakeBotFather();
    const env = signedInEnv();
    const first = await board(home, botFather, env);
    await waitFor(() => countTelegramBots(first.server.seed) === 1);
    await first.server.close();
    const db = openDatabase(databasePath(home));
    saveTelegramBotProfile(db, { ...telegramBotProfile(db), description: 'Set while closed' });
    db.close();
    await board(home, botFather, env);
    await waitFor(() => [...botFather.bots.values()][0]?.description === 'Set while closed');
  });

  it('applies the profile once the account signs in again', async () => {
    const home = tempHome();
    const botFather = fakeBotFather();
    botFather.bots.set('trk_00000001_bot', {
      botId: '6000000001',
      token: 't',
      name: 'tracker',
      description: '',
      about: '',
      userpic: null,
      commands: [],
    });
    const db = openDatabase(databasePath(home));
    addTelegramBot(db, { telegramBotId: '6000000001', username: 'trk_00000001_bot', token: 't' });
    saveTelegramBotProfile(db, { ...telegramBotProfile(db), about: 'Saved while signed out' });
    db.close();
    const server = await startTestServer({
      home,
      env: signedInEnv(),
      telegramConnector: fakeTelegram({ botFather }).connect,
    });
    await server.api('POST', '/api/telegram/sign-in', {
      apiId: 12345,
      apiHash: 'abc123hash',
      phone: '+15550001111',
    });
    await server.api('POST', '/api/telegram/code', { code: '24680' });
    await waitFor(() => botFather.bots.get('trk_00000001_bot')?.about === 'Saved while signed out');
  });
});
