import { ensureProject, getSession, recordSession, schemaVersion } from '@tracker/core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { startReconciling } from '../src/reconcile.ts';
import { type Tmux, tmuxAvailable } from '../src/tmux.ts';
import { openTemporaryDatabase } from './reconcile-harness.ts';
import { privateTmux, stopTmuxServer, waitFor } from './tmux-harness.ts';

const noTmuxEnv: NodeJS.ProcessEnv = { PATH: '/nonexistent' };

function paneOf(tmux: Tmux, name: string): string {
  return tmux.run(['display-message', '-p', '-t', `=${name}:`, '#{pane_id}']).trim();
}

function startSleeper(tmux: Tmux, name: string): string {
  tmux.run(['new-session', '-d', '-s', name, '--', 'sleep', '30']);
  return paneOf(tmux, name);
}

describe.skipIf(!tmuxAvailable())('startReconciling', () => {
  it('ends a session whose pane died on its socket and announces the change', async () => {
    const { tmux, env } = privateTmux();
    const pane = startSleeper(tmux, 'doomed');
    startSleeper(tmux, 'keepalive');
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    tmux.run(['kill-session', '-t', '=doomed']);
    const onChange = vi.fn();
    const stop = startReconciling(db, env, 20, onChange, () => undefined);
    onTestFinished(stop);
    await waitFor(() => getSession(db, 's1').state === 'ended');
    expect(onChange).toHaveBeenCalled();
  });

  it('ends nothing while a newer trk owns the database', async () => {
    const { tmux, env } = privateTmux();
    const pane = startSleeper(tmux, 'doomed');
    startSleeper(tmux, 'keepalive');
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    tmux.run(['kill-session', '-t', '=doomed']);
    db.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    const onFailure = vi.fn();
    const stop = startReconciling(db, env, 20, vi.fn(), onFailure);
    onTestFinished(stop);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(getSession(db, 's1').state).not.toBe('ended');
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('keeps a session whose pane is still alive', async () => {
    const { tmux, env } = privateTmux();
    const pane = startSleeper(tmux, 'alive');
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const onChange = vi.fn();
    const stop = startReconciling(db, env, 20, onChange, () => undefined);
    onTestFinished(stop);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(getSession(db, 's1').state).toBe('idle');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a live session on one socket although a dead one on another has the same pane id', async () => {
    const first = privateTmux();
    const second = privateTmux();
    const deadPane = startSleeper(first.tmux, 'doomed');
    startSleeper(first.tmux, 'keepalive');
    const livePane = startSleeper(second.tmux, 'alive');
    expect(livePane).toBe(deadPane);
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    const sighting = (id: string, socketPath: string) => ({
      id,
      projectId: project.id,
      tmuxTarget: livePane,
      tmuxSocket: socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    recordSession(db, sighting('dead', first.tmux.socketPath));
    recordSession(db, sighting('live', second.tmux.socketPath));
    first.tmux.run(['kill-session', '-t', '=doomed']);
    const stop = startReconciling(
      db,
      process.env,
      20,
      () => undefined,
      () => undefined,
    );
    onTestFinished(stop);
    await waitFor(() => getSession(db, 'dead').state === 'ended');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(getSession(db, 'live').state).toBe('idle');
  });

  it('ends a session whose pane id was reused by a restarted tmux server', async () => {
    const { tmux, env, socket } = privateTmux();
    const pane = startSleeper(tmux, 'first');
    const earlierPid = Number(tmux.run(['display-message', '-p', '#{pid}']).trim());
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: earlierPid,
      cardIdHint: null,
    });
    stopTmuxServer(tmux, socket);
    expect(startSleeper(tmux, 'second')).toBe(pane);
    const stop = startReconciling(
      db,
      env,
      20,
      () => undefined,
      () => undefined,
    );
    onTestFinished(stop);
    await waitFor(() => getSession(db, 's1').state === 'ended');
  });

  it('ends a session when the tmux server behind its socket is gone', async () => {
    const { tmux, env, socket } = privateTmux();
    const pane = startSleeper(tmux, 'doomed');
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    stopTmuxServer(tmux, socket);
    const stop = startReconciling(
      db,
      env,
      20,
      () => undefined,
      () => undefined,
    );
    onTestFinished(stop);
    await waitFor(() => getSession(db, 's1').state === 'ended');
  });
});

describe.skipIf(!tmuxAvailable())('startReconciling and dead board panes', () => {
  async function deadBoardSession(tmux: Tmux, name: string): Promise<string> {
    tmux.run(['new-session', '-d', '-s', name, '--', 'sleep', '0.2']);
    tmux.run(['set-option', '-w', '-t', `=${name}:`, 'remain-on-exit', 'on']);
    await waitFor(
      () => tmux.run(['display-message', '-p', '-t', `=${name}:`, '#{pane_dead}']).trim() === '1',
    );
    return paneOf(tmux, name);
  }

  function hasSession(tmux: Tmux, name: string): boolean {
    return tmux.run(['list-sessions', '-F', '#{session_name}']).split('\n').includes(name);
  }

  it('closes a long-dead board session on a socket the tracker has recorded', async () => {
    const { tmux, env } = privateTmux();
    startSleeper(tmux, 'keepalive');
    const pane = await deadBoardSession(tmux, 'trk-0a1b2c3d');
    const db = openTemporaryDatabase();
    recordSession(db, {
      id: 's1',
      projectId: ensureProject(db, '/work/app').id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const stop = startReconciling(db, env, 20, vi.fn(), () => undefined, 0);
    onTestFinished(stop);
    await waitFor(() => !hasSession(tmux, 'trk-0a1b2c3d'));
    expect(getSession(db, 's1').state).toBe('ended');
  });

  it('keeps a dead board session within the grace period', async () => {
    const { tmux, env } = privateTmux();
    const pane = await deadBoardSession(tmux, 'trk-0a1b2c3d');
    const db = openTemporaryDatabase();
    recordSession(db, {
      id: 's1',
      projectId: ensureProject(db, '/work/app').id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const stop = startReconciling(db, env, 20, vi.fn(), () => undefined);
    onTestFinished(stop);
    await waitFor(() => getSession(db, 's1').state === 'ended');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(hasSession(tmux, 'trk-0a1b2c3d')).toBe(true);
  });

  it('leaves dead board sessions alone on a socket the tracker has never recorded', async () => {
    const { tmux, env } = privateTmux();
    await deadBoardSession(tmux, 'trk-0a1b2c3d');
    const db = openTemporaryDatabase();
    const stop = startReconciling(db, env, 20, vi.fn(), () => undefined, 0);
    onTestFinished(stop);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(hasSession(tmux, 'trk-0a1b2c3d')).toBe(true);
  });
});

describe('startReconciling without a working tmux', () => {
  it('ends nothing when tmux cannot be run', async () => {
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%1',
      tmuxSocket: '/tmp/tmux-1000/gone',
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const onChange = vi.fn();
    const stop = startReconciling(db, noTmuxEnv, 20, onChange, () => undefined);
    onTestFinished(stop);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(getSession(db, 's1').state).toBe('idle');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('never ends a session recorded without a socket', async () => {
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%1',
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const onChange = vi.fn();
    const stop = startReconciling(db, process.env, 20, onChange, () => undefined);
    onTestFinished(stop);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(getSession(db, 's1').state).toBe('idle');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports a failure inside the timer to onFailure instead of throwing', async () => {
    const db = openTemporaryDatabase();
    const onFailure = vi.fn();
    const stop = startReconciling(db, process.env, 20, () => undefined, onFailure);
    onTestFinished(stop);
    db.close();
    await waitFor(() => onFailure.mock.calls.length > 0);
    expect(onFailure.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  it('stops checking after the stop function is called', async () => {
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%1',
      tmuxSocket: '/tmp/tmux-1000/gone',
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const onFailure = vi.fn();
    const stop = startReconciling(db, noTmuxEnv, 20, () => undefined, onFailure);
    stop();
    db.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(onFailure).not.toHaveBeenCalled();
  });
});
