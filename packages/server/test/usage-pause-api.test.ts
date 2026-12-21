import { readFileSync } from 'node:fs';
import {
  errorLogPath,
  getCard,
  getSession,
  pauseSession,
  recordSession,
  recordUsage,
  schemaVersion,
  setSessionState,
  updateCard,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { startTestServer } from './harness.ts';
import { noProcesses, testProcesses } from './process-harness.ts';
import { boardWithSessionInTmux, sessionId } from './session-in-tmux.ts';
import { recordingProgram, waitFor } from './tmux-harness.ts';

const resetMessage = 'The usage limit has reset. Continue where you left off.';
const continueMessage = 'Continue where you left off.';
const sessionPath = `/api/sessions/${sessionId}`;
const longAgo = '2026-01-01T00:00:00.000Z';
const olderSessionId = '5e5e5e5e-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

describe('GET /api/usage', () => {
  it('answers null before any status line reported usage', async () => {
    const server = await startTestServer();
    expect(await server.api('GET', '/api/usage')).toEqual({ status: 200, body: null });
  });

  it('answers the latest usage snapshot', async () => {
    const server = await startTestServer();
    const fiveHour = { usedPercent: 23, resetsAt: hoursFromNow(2) };
    recordUsage(server.seed, { fiveHour, sevenDay: null });
    expect(await server.api('GET', '/api/usage')).toMatchObject({
      status: 200,
      body: { fiveHour, sevenDay: null },
    });
  });
});

describe.skipIf(!tmuxAvailable())('the pause threshold of a card', () => {
  it('is set and turned off through the card', async () => {
    const { server, cardId } = await boardWithSessionInTmux();
    const path = `/api/cards/${String(cardId)}`;
    const set = await server.api('PATCH', path, { pauseAtPercent: 80 });
    expect(set.body).toMatchObject({ card: { pauseAtPercent: 80 } });
    const off = await server.api('PATCH', path, { pauseAtPercent: null });
    expect(off.body).toMatchObject({ card: { pauseAtPercent: null } });
  });

  it.each([49, 101, 80.5, '80'])('refuses %s as a threshold', async (pauseAtPercent) => {
    const { server, cardId } = await boardWithSessionInTmux();
    const response = await server.api('PATCH', `/api/cards/${String(cardId)}`, {
      pauseAtPercent,
    });
    expect(response.status).toBe(400);
  });
});

describe.skipIf(!tmuxAvailable())('resuming a session paused at the usage limit', () => {
  it('pastes the reset message into the session once its window has reset', async () => {
    const { server, recorder, pasted } = await boardWithSessionInTmux({ resumeCheckMs: 50 });
    pauseSession(server.seed, sessionId, 'usage', longAgo);
    await waitFor(() => recorder.received() === pasted(resetMessage), 5000);
    await waitFor(() => getSession(server.seed, sessionId).state === 'idle');
    expect(getSession(server.seed, sessionId)).toMatchObject({
      state: 'idle',
      pauseReason: null,
      pausedUntil: null,
    });
  });

  it('leaves a due pause alone while a newer tabline owns the database', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ resumeCheckMs: 50 });
    server.seed.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    pauseSession(server.seed, sessionId, 'usage', longAgo);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(recorder.received()).toBe('');
    expect(getSession(server.seed, sessionId).state).toBe('paused');
  });

  it('waits while the window has not reset', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ resumeCheckMs: 50 });
    pauseSession(server.seed, sessionId, 'usage', hoursFromNow(1));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(recorder.received()).toBe('');
    expect(getSession(server.seed, sessionId).state).toBe('paused');
  });

  it('stays paused and logs once when the session cannot be reached', async () => {
    const { server, recorder } = await boardWithSessionInTmux({
      resumeCheckMs: 50,
      claudePidOf: () => 999_999,
    });
    pauseSession(server.seed, sessionId, 'usage', longAgo);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(recorder.received()).toBe('');
    expect(getSession(server.seed, sessionId).state).toBe('paused');
    const refusals = readFileSync(errorLogPath(server.home), 'utf8')
      .split('\n')
      .filter((line) => line.includes('could not resume'));
    expect(refusals).toHaveLength(1);
  });
});

describe.skipIf(!tmuxAvailable())('resuming only what the watcher is meant to resume', () => {
  it('leaves a session paused by hand to the user', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ resumeCheckMs: 50 });
    pauseSession(server.seed, sessionId, 'manual', null);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(recorder.received()).toBe('');
    expect(getSession(server.seed, sessionId).state).toBe('paused');
  });

  it('pastes the reset message only once', async () => {
    const { server, recorder, pasted } = await boardWithSessionInTmux({ resumeCheckMs: 50 });
    pauseSession(server.seed, sessionId, 'usage', longAgo);
    await waitFor(() => recorder.received() === pasted(resetMessage), 5000);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(recorder.received()).toBe(pasted(resetMessage));
  });
});

describe.skipIf(!tmuxAvailable())('a system where the board cannot check processes', () => {
  const unavailable = {
    ...noProcesses(),
    checksUnavailable: () => 'there is no /proc to check processes in',
  };

  it('refuses to resume with a reason of its own', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ claudeProcesses: unavailable });
    pauseSession(server.seed, sessionId, 'manual', null);
    const response = await server.api('POST', `${sessionPath}/unpause`, {});
    expect(response).toMatchObject({
      status: 409,
      body: { reason: 'process-checks-unavailable' },
    });
    expect((response.body as { error: string }).error).toContain('there is no /proc');
    expect(recorder.received()).toBe('');
  });

  it('logs why the watcher could not resume', async () => {
    const { server } = await boardWithSessionInTmux({
      resumeCheckMs: 50,
      claudeProcesses: unavailable,
    });
    pauseSession(server.seed, sessionId, 'usage', longAgo);
    await waitFor(() => {
      try {
        return readFileSync(errorLogPath(server.home), 'utf8').includes('there is no /proc');
      } catch {
        return false;
      }
    });
  });
});

describe.skipIf(!tmuxAvailable())('pausing and resuming a session by hand', () => {
  it('interrupts the session with Escape and marks it paused', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ state: 'working' });
    const response = await server.api('POST', `${sessionPath}/pause`, {});
    expect(response).toMatchObject({
      status: 200,
      body: { state: 'paused', pauseReason: 'manual' },
    });
    await waitFor(() => recorder.received() === '\u001b');
  });

  it('pauses a session resumed by hand into a board pane whose process id an older session once had', async () => {
    const recorder = recordingProgram({ keepsShell: true });
    const { server, cardId } = await boardWithSessionInTmux({
      recorder,
      state: 'working',
      programArgs: ['--resume', sessionId],
      claudePidOf: () => null,
      claudeProcesses: testProcesses({ stubs: [recorder.program] }),
    });
    recordSession(server.seed, {
      id: olderSessionId,
      projectId: getCard(server.seed, cardId).projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
      claudePid: recorder.pid(),
    });
    setSessionState(server.seed, olderSessionId, 'ended');
    server.seed
      .prepare('UPDATE session SET last_activity_at = ? WHERE id = ?')
      .run(longAgo, olderSessionId);
    const response = await server.api('POST', `${sessionPath}/pause`, {});
    expect(response).toMatchObject({ status: 200, body: { state: 'paused' } });
    await waitFor(() => recorder.received() === '\u001b');
  });

  it('refuses to pause a pane that runs another program', async () => {
    const { server, recorder } = await boardWithSessionInTmux({ claudePidOf: () => 999_999 });
    const response = await server.api('POST', `${sessionPath}/pause`, {});
    expect(response).toMatchObject({ status: 409, body: { reason: 'pane-not-session' } });
    expect(recorder.received()).toBe('');
    expect(getSession(server.seed, sessionId).state).not.toBe('paused');
  });

  it('resumes a session paused by hand with a message to continue', async () => {
    const { server, recorder, pasted } = await boardWithSessionInTmux();
    pauseSession(server.seed, sessionId, 'manual', null);
    const response = await server.api('POST', `${sessionPath}/unpause`, {});
    expect(response).toMatchObject({ status: 200, body: { state: 'idle', pauseReason: null } });
    await waitFor(() => recorder.received() === pasted(continueMessage));
  });

  it('refuses to resume early while usage is still at the threshold of the card', async () => {
    const { server, cardId, recorder } = await boardWithSessionInTmux();
    updateCard(server.seed, cardId, { pauseAtPercent: 80 });
    const resetsAt = hoursFromNow(1);
    recordUsage(server.seed, { fiveHour: { usedPercent: 85, resetsAt }, sevenDay: null });
    pauseSession(server.seed, sessionId, 'usage', resetsAt);
    const response = await server.api('POST', `${sessionPath}/unpause`, {});
    expect(response).toMatchObject({ status: 409, body: { reason: 'usage-still-high' } });
    expect(recorder.received()).toBe('');
  });

  it('resumes early once the threshold of the card is raised', async () => {
    const { server, cardId, recorder, pasted } = await boardWithSessionInTmux();
    updateCard(server.seed, cardId, { pauseAtPercent: 90 });
    const resetsAt = hoursFromNow(1);
    recordUsage(server.seed, { fiveHour: { usedPercent: 85, resetsAt }, sevenDay: null });
    pauseSession(server.seed, sessionId, 'usage', resetsAt);
    expect((await server.api('POST', `${sessionPath}/unpause`, {})).status).toBe(200);
    await waitFor(() => recorder.received() === pasted(resetMessage));
  });

  it('keeps a session paused when its pane cannot be reached', async () => {
    const { server } = await boardWithSessionInTmux({ claudePidOf: () => 999_999 });
    pauseSession(server.seed, sessionId, 'manual', null);
    const response = await server.api('POST', `${sessionPath}/unpause`, {});
    expect(response).toMatchObject({ status: 409, body: { reason: 'pane-not-session' } });
    expect(getSession(server.seed, sessionId).state).toBe('paused');
  });

  it('answers a session that is not paused as it is', async () => {
    const { server, recorder } = await boardWithSessionInTmux();
    setSessionState(server.seed, sessionId, 'idle');
    const response = await server.api('POST', `${sessionPath}/unpause`, {});
    expect(response).toMatchObject({ status: 200, body: { state: 'idle' } });
    expect(recorder.received()).toBe('');
  });
});
