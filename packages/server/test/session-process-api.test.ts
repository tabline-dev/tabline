import {
  createCard,
  ensureProject,
  recordSession,
  type SessionState,
  setSessionState,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { procProcessTable } from '../src/claude-process.ts';
import { tmuxAvailable } from '../src/tmux.ts';
import { startTestServer } from './harness.ts';
import { noProcesses, testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { privateTmux, recordingProgram, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const laterSessionId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const sessionName = 'tabline-0a1b2c3d';
const processPath = `/api/sessions/${sessionId}/process`;
const continuePath = `/api/sessions/${sessionId}/continue`;

interface SessionInTmux {
  readonly state?: SessionState;
  readonly claudePidOf?: (programPid: number) => number | null;
  readonly otherProgram?: boolean;
}

function isStopped(pid: number): boolean {
  return procProcessTable().read(pid)?.stopped === true;
}

function continueOnFinish(pid: number): void {
  onTestFinished(() => {
    try {
      process.kill(pid, 'SIGCONT');
    } catch {
      return;
    }
  });
}

async function boardWithSessionInTmux(setup: SessionInTmux = {}) {
  const recorder = recordingProgram({ keepsShell: true });
  const { tmux, env } = privateTmux();
  tmux.run([
    'new-session',
    '-d',
    '-s',
    sessionName,
    '--',
    'sh',
    '-c',
    `'${recorder.program}'; true`,
  ]);
  await waitFor(recorder.ready);
  const serverPid = Number(tmux.run(['display-message', '-p', '#{pid}']).trim());
  const processes = testProcesses({
    stubs: setup.otherProgram === true ? [] : [recorder.program],
  });
  const server = await startTestServer({ env, claudeProcesses: processes });
  const card = createCard(server.seed, {
    projectId: ensureProject(server.seed, tempFolder('tabline-process-')).id,
    title: 'Fix login',
    createdBy: 'user',
    items: [],
  });
  recordSession(server.seed, {
    id: sessionId,
    projectId: card.projectId,
    tmuxTarget: sessionName,
    tmuxSocket: tmux.socketPath,
    tmuxServerPid: serverPid,
    cardIdHint: card.id,
    claudePid: (setup.claudePidOf ?? ((programPid) => programPid))(recorder.pid()),
  });
  setSessionState(server.seed, sessionId, setup.state ?? 'done');
  const pause = () => {
    continueOnFinish(recorder.pid());
    process.kill(recorder.pid(), 'SIGSTOP');
    return waitFor(() => isStopped(recorder.pid()));
  };
  return { server, tmux, card, recorder, processes, pause };
}

describe.skipIf(!tmuxAvailable())('GET /api/sessions/:id/process', () => {
  it('says the session Claude in the pane is running', async () => {
    const { server } = await boardWithSessionInTmux();
    expect(await server.api('GET', processPath)).toEqual({
      status: 200,
      body: { state: 'running' },
    });
  });

  it('says the session is paused while its Claude is stopped', async () => {
    const { server, pause } = await boardWithSessionInTmux();
    await pause();
    expect(await server.api('GET', processPath)).toEqual({
      status: 200,
      body: { state: 'stopped' },
    });
  });

  it('says the session ended once its pane is gone', async () => {
    const { server, tmux } = await boardWithSessionInTmux();
    tmux.run(['kill-session', '-t', sessionName]);
    expect(await server.api('GET', processPath)).toEqual({
      status: 200,
      body: { state: 'ended' },
    });
  });

  it('says the session ended when the tracker has ended it', async () => {
    const { server } = await boardWithSessionInTmux({ state: 'ended' });
    expect((await server.api('GET', processPath)).body).toEqual({ state: 'ended' });
  });

  it('does not guess when the pane runs a program that is not the session Claude', async () => {
    const { server, pause } = await boardWithSessionInTmux({ otherProgram: true });
    await pause();
    expect((await server.api('GET', processPath)).body).toEqual({ state: 'unknown' });
  });

  it('does not guess for a session that runs outside tmux', async () => {
    const server = await startTestServer();
    recordSession(server.seed, {
      id: sessionId,
      projectId: ensureProject(server.seed, tempFolder('tabline-process-')).id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect((await server.api('GET', processPath)).body).toEqual({ state: 'unknown' });
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', processPath)).status).toBe(404);
  });

  it('refuses a session id that is not a Claude session id', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', '/api/sessions/--x/process')).status).toBe(400);
  });
});

describe.skipIf(!tmuxAvailable())('POST /api/sessions/:id/continue', () => {
  it('continues a paused session Claude and says it runs again', async () => {
    const { server, recorder, processes, pause } = await boardWithSessionInTmux();
    await pause();
    expect(await server.api('POST', continuePath, {})).toEqual({
      status: 200,
      body: { state: 'running' },
    });
    expect(processes.continued).toEqual([recorder.pid()]);
    expect(isStopped(recorder.pid())).toBe(false);
  });

  it('sends no signal to a session Claude that already runs', async () => {
    const { server, processes } = await boardWithSessionInTmux();
    expect(await server.api('POST', continuePath, {})).toEqual({
      status: 200,
      body: { state: 'running' },
    });
    expect(processes.continued).toEqual([]);
  });

  it('signals nothing when the pane runs a program that is not the session Claude', async () => {
    const { server, processes, pause } = await boardWithSessionInTmux({ otherProgram: true });
    await pause();
    expect(await server.api('POST', continuePath, {})).toEqual({
      status: 409,
      body: {
        error: 'The session pane runs another program, so the board left it alone',
        reason: 'pane-not-session',
      },
    });
    expect(processes.continued).toEqual([]);
  });

  it('signals nothing when the recorded Claude has since been seen in another session', async () => {
    const { server, card, recorder, processes, pause } = await boardWithSessionInTmux();
    recordSession(server.seed, {
      id: laterSessionId,
      projectId: card.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
      claudePid: recorder.pid(),
    });
    await pause();
    expect((await server.api('POST', continuePath, {})).status).toBe(409);
    expect(processes.continued).toEqual([]);
  });

  it('signals nothing when the session has no Claude on record and none of its Claude runs in the pane', async () => {
    const { server, processes, pause } = await boardWithSessionInTmux({
      claudePidOf: () => null,
    });
    await pause();
    expect((await server.api('POST', continuePath, {})).status).toBe(409);
    expect(processes.continued).toEqual([]);
  });

  it('refuses a session that runs outside tmux with a reason of its own', async () => {
    const server = await startTestServer();
    recordSession(server.seed, {
      id: sessionId,
      projectId: ensureProject(server.seed, tempFolder('tabline-process-')).id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect(await server.api('POST', continuePath, {})).toMatchObject({
      status: 409,
      body: { reason: 'outside-tmux' },
    });
  });

  it('refuses with a reason of its own when it cannot check processes on this system', async () => {
    const server = await startTestServer({
      claudeProcesses: { ...noProcesses(), checksUnavailable: () => 'there is no /proc' },
    });
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', sessionName, '--', 'sleep', '30']);
    recordSession(server.seed, {
      id: sessionId,
      projectId: ensureProject(server.seed, tempFolder('tabline-process-')).id,
      tmuxTarget: sessionName,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect(await server.api('POST', continuePath, {})).toMatchObject({
      status: 409,
      body: { reason: 'process-checks-unavailable' },
    });
  });

  it('refuses a session that has ended and offers to resume it', async () => {
    const { server, tmux, processes } = await boardWithSessionInTmux();
    tmux.run(['kill-session', '-t', sessionName]);
    expect(await server.api('POST', continuePath, {})).toEqual({
      status: 409,
      body: { error: 'The session has ended; resume it instead', reason: 'session-ended' },
    });
    expect(processes.continued).toEqual([]);
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const server = await startTestServer();
    expect((await server.api('POST', continuePath, {})).status).toBe(404);
  });
});
