import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createCardIn, sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

describe('hooks from a stale copy of a session', () => {
  function liveClaude(sandbox: Sandbox): number {
    const folder = join(sandbox.root, 'bin');
    mkdirSync(folder, { recursive: true });
    const script = join(folder, 'claude');
    writeFileSync(script, 'setInterval(() => {}, 1000);\n');
    chmodSync(script, 0o755);
    const child = spawn(process.execPath, [script], { stdio: 'ignore' });
    onTestFinished(() => {
      child.kill();
    });
    if (child.pid === undefined) throw new Error('The stand-in Claude Code did not start');
    return child.pid;
  }

  const pane = { TMUX: '/tmp/tmux-1000/board,123,0', TMUX_PANE: '%3' };
  const stalePid = '2147483646';

  it('does not end a session whose current Claude Code is alive', () => {
    const sandbox = createSandbox();
    const current = String(liveClaude(sandbox));
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { ...pane, CLAUDE_PID: current },
    });
    const result = sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', {
      env: { CLAUDE_PID: stalePid },
    });
    expect(result.status).toBe(0);
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'idle',
      tmuxTarget: '%3',
      tmuxSocket: '/tmp/tmux-1000/board',
      claudePid: Number(current),
    });
    expect(readFileSync(join(sandbox.home, 'errors.log'), 'utf8')).toContain(
      `session-end from stale Claude Code process ${stalePid} of session s1 ignored`,
    );
  });

  it('does not let a stop from a stale copy mark the live session as waiting', () => {
    const sandbox = createSandbox();
    const current = String(liveClaude(sandbox));
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: { ...pane, CLAUDE_PID: current },
    });
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { stop_hook_active: false },
      env: { CLAUDE_PID: stalePid },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', tmuxTarget: '%3' });
  });

  it('takes a hook that names no Claude Code process as unknown, not stale', () => {
    const sandbox = createSandbox();
    const current = String(liveClaude(sandbox));
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: { ...pane, CLAUDE_PID: current },
    });
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('ends the session on a session end from its current Claude Code', () => {
    const sandbox = createSandbox();
    const current = String(liveClaude(sandbox));
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { ...pane, CLAUDE_PID: current },
    });
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', {
      env: { ...pane, CLAUDE_PID: current },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('ended');
  });

  it('takes over a session whose recorded Claude Code is gone', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { CLAUDE_PID: stalePid },
    });
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { ...pane, CLAUDE_PID: '2147483645' },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ claudePid: 2147483645, tmuxTarget: '%3' });
  });

  it('takes over a session whose recorded Claude Code went on to another session', () => {
    const sandbox = createSandbox();
    const shared = String(liveClaude(sandbox));
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { CLAUDE_PID: shared },
    });
    sendHook(sandbox, 'session-start', 'session-start-resume', 's2', {
      env: { CLAUDE_PID: shared },
    });
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { ...pane, CLAUDE_PID: stalePid },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      claudePid: Number(stalePid),
      tmuxTarget: '%3',
    });
  });
});

describe('a hook run under the Claude of another session', () => {
  const otherClaude = {
    CLAUDE_CODE_SESSION_ID: 'session-a',
    CLAUDE_PID: '4242',
    TMUX: '/tmp/tmux-1000/default,123,0',
    TMUX_PANE: '%10',
  };

  it('records the session without the pane or Claude process of the other session', () => {
    const sandbox = createSandbox();
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 'session-b', {
      env: otherClaude,
    });
    expect(result.status).toBe(0);
    expect(sessionIn(sandbox, 'session-b')).toMatchObject({
      state: 'idle',
      claudePid: null,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
    });
  });

  it('does not record the Claude arguments the other session was launched with', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-b', {
      env: { ...otherClaude, TABLINE_CLAUDE_ARGS: '["--channels","x"]' },
    });
    expect(sessionIn(sandbox, 'session-b').claudeArgs).toBeNull();
  });

  it('does not attach the card the other session was launched for', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-b', {
      env: { ...otherClaude, TABLINE_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 'session-b').cardId).toBeNull();
  });

  it('keeps recording the state of the session', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-b', { env: otherClaude });
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 'session-b', {
      env: otherClaude,
    });
    expect(sessionIn(sandbox, 'session-b').state).toBe('working');
  });

  it('records the pane and Claude process when the environment names the session itself', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-a', { env: otherClaude });
    expect(sessionIn(sandbox, 'session-a')).toMatchObject({
      claudePid: 4242,
      tmuxTarget: '%10',
      tmuxSocket: '/tmp/tmux-1000/default',
    });
  });

  it('carries the card over /clear when the environment still names the cleared session', () => {
    const sandbox = createSandbox();
    const before = { ...otherClaude, CLAUDE_CODE_SESSION_ID: 's1' };
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...before, TABLINE_CARD_ID: '1' },
    });
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: before });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: before });
    expect(sessionIn(sandbox, 's2')).toMatchObject({ cardId: 1, claudePid: 4242 });
  });

  it('treats a clear whose environment names no recorded session as the hook of another session', () => {
    const sandbox = createSandbox();
    const envFile = join(sandbox.root, 'claude-env');
    writeFileSync(envFile, '');
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...otherClaude, TABLINE_CARD_ID: '1', CLAUDE_ENV_FILE: envFile },
    });
    expect(sessionIn(sandbox, 's2')).toMatchObject({
      cardId: null,
      claudePid: null,
      tmuxTarget: null,
      tmuxSocket: null,
    });
    expect(readFileSync(envFile, 'utf8')).toBe('');
  });

  it('treats a clear whose environment names a session of another Claude process as the hook of another session', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-a', {
      env: { ...otherClaude, CLAUDE_PID: '5151' },
    });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: otherClaude });
    expect(sessionIn(sandbox, 's2')).toMatchObject({ claudePid: null, tmuxTarget: null });
  });

  it('carries the card over /clear when the environment already names the new session', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...otherClaude, CLAUDE_CODE_SESSION_ID: 's1', TABLINE_CARD_ID: '1' },
    });
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', {
      env: { ...otherClaude, CLAUDE_CODE_SESSION_ID: 's1' },
    });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...otherClaude, CLAUDE_CODE_SESSION_ID: 's2' },
    });
    expect(sessionIn(sandbox, 's2')).toMatchObject({ cardId: 1, claudePid: 4242 });
  });
});
