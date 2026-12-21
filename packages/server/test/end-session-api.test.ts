import {
  addTelegramBot,
  bindTelegramBot,
  getSession,
  recordLaunch,
  replaceClaudeArgs,
  setSessionState,
  telegramBotOfSession,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { telegramChannel } from '../src/telegram/telegram-channel.ts';
import { tmuxAvailable } from '../src/tmux.ts';
import { boardWithSessionInTmux, sessionId, sessionName } from './session-in-tmux.ts';
import { waitFor } from './tmux-harness.ts';

const endPath = `/api/sessions/${sessionId}/end`;

describe.skipIf(!tmuxAvailable())('ending a session from the board', () => {
  it('clears the prompt with Ctrl+C, then sends /exit through the verified pane', async () => {
    const { server, recorder, pasted } = await boardWithSessionInTmux();
    const response = await server.api('POST', endPath, {});
    expect(response).toMatchObject({ status: 200, body: { id: sessionId } });
    await waitFor(() => recorder.received() === `\u0003${pasted('/exit')}`);
  });

  it('releases the Telegram bot once the Claude process has exited and drops the channel', async () => {
    const { server, recorder } = await boardWithSessionInTmux();
    replaceClaudeArgs(server.seed, sessionId, ['--channels', telegramChannel]);
    const bot = addTelegramBot(server.seed, {
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: 'token',
    });
    bindTelegramBot(server.seed, bot.telegramBotId, sessionId);
    expect((await server.api('POST', endPath, {})).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(telegramBotOfSession(server.seed, sessionId)?.id).toBe(bot.id);
    process.kill(recorder.pid(), 'SIGKILL');
    await waitFor(() => telegramBotOfSession(server.seed, sessionId) === null);
    expect(getSession(server.seed, sessionId).claudeArgs).toEqual([]);
  });

  it('keeps the bot when the session was resumed in a new process before the old one exited', async () => {
    const { server, recorder, tmux } = await boardWithSessionInTmux();
    const bot = addTelegramBot(server.seed, {
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: 'token',
    });
    bindTelegramBot(server.seed, bot.telegramBotId, sessionId);
    expect((await server.api('POST', endPath, {})).status).toBe(200);
    recordLaunch(server.seed, sessionId, {
      tmuxTarget: 'tabline-0000000b',
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      claudePid: 999_999_999,
    });
    process.kill(recorder.pid(), 'SIGKILL');
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(telegramBotOfSession(server.seed, sessionId)?.id).toBe(bot.id);
  });

  it('refuses to end a pane that runs another program and sends it nothing', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ claudePidOf: () => 999_999 });
    const response = await server.api('POST', endPath, {});
    expect(response).toMatchObject({ status: 409, body: { reason: 'pane-not-session' } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(recorder.received()).toBe('');
  });

  it('refuses to end a session that has already ended', async () => {
    const { server, recorder } = await boardWithSessionInTmux();
    setSessionState(server.seed, sessionId, 'ended');
    const response = await server.api('POST', endPath, {});
    expect(response).toMatchObject({ status: 409, body: { reason: 'no-live-session' } });
    expect(recorder.received()).toBe('');
    expect(getSession(server.seed, sessionId).state).toBe('ended');
  });

  it('refuses a session whose Claude crashed before the tracker noticed, and sends nothing', async () => {
    const { server, tmux, recorder, sendPath, stepId } = await boardWithSessionInTmux();
    tmux.run(['set-option', '-w', '-t', `=${sessionName}:`, 'remain-on-exit', 'on']);
    process.kill(recorder.pid(), 'SIGKILL');
    await waitFor(
      () =>
        tmux.run(['display-message', '-p', '-t', `=${sessionName}:`, '#{pane_dead}']).trim() ===
        '1',
    );
    expect(getSession(server.seed, sessionId).state).toBe('done');
    const ended = await server.api('POST', endPath, {});
    expect(ended).toMatchObject({ status: 409, body: { reason: 'no-live-session' } });
    const sent = await server.api('POST', sendPath, { itemIds: [stepId('Patch')] });
    expect(sent.status).toBe(409);
    expect(recorder.received()).toBe('');
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const { server } = await boardWithSessionInTmux();
    const unknown = '00000000-0000-4000-8000-000000000000';
    const response = await server.api('POST', `/api/sessions/${unknown}/end`, {});
    expect(response.status).toBe(404);
  });
});
