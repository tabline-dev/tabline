import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

describe('tmux environment', () => {
  it('records the tmux socket and pane the hook runs in', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: { TMUX: '/tmp/tmux-1000/work,123,0', TMUX_PANE: '%3' },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      tmuxSocket: '/tmp/tmux-1000/work',
      tmuxTarget: '%3',
      tmuxServerPid: 123,
    });
  });

  it('keeps a comma inside the socket path', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: { TMUX: '/tmp/a,b/tmux-1000/default,123,0', TMUX_PANE: '%3' },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      tmuxSocket: '/tmp/a,b/tmux-1000/default',
      tmuxServerPid: 123,
    });
  });

  it('records no socket when TMUX does not end in a server pid and session index', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: { TMUX: '/tmp/tmux-1000/default', TMUX_PANE: '%3' },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ tmuxSocket: null, tmuxServerPid: null });
  });

  it('records no socket outside tmux or when TMUX is empty', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's2', { env: { TMUX: '' } });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      tmuxSocket: null,
      tmuxTarget: null,
      tmuxServerPid: null,
    });
    expect(sessionIn(sandbox, 's2')).toMatchObject({ tmuxSocket: null });
  });
});

describe('session titles and process ids', () => {
  function transcriptIn(sandbox: Sandbox, lines: readonly unknown[]) {
    const userHome = join(sandbox.root, 'user');
    const folder = join(userHome, '.claude', 'projects', '-work-app');
    mkdirSync(folder, { recursive: true });
    const path = join(folder, 's1.jsonl');
    writeFileSync(path, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    return { userHome, path };
  }

  it('records the session title from the transcript on every hook that sees the session', () => {
    const sandbox = createSandbox();
    const { userHome, path } = transcriptIn(sandbox, [
      { type: 'ai-title', aiTitle: 'Трекер для агент-сессий', sessionId: 's1' },
    ]);
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      overrides: { transcript_path: path },
      env: { HOME: userHome },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      title: 'Трекер для агент-сессий',
      titleKind: 'ai-title',
    });
    writeFileSync(
      path,
      `${JSON.stringify({ type: 'custom-title', customTitle: 'Renamed', sessionId: 's1' })}\n`,
      { flag: 'a' },
    );
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { transcript_path: path, stop_hook_active: false },
      env: { HOME: userHome },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ title: 'Renamed', titleKind: 'custom-title' });
  });

  it('reads the title from the projects folder of CLAUDE_CONFIG_DIR', () => {
    const sandbox = createSandbox();
    const configFolder = join(sandbox.root, 'claude-config');
    const folder = join(configFolder, 'projects', '-work-app');
    mkdirSync(folder, { recursive: true });
    const path = join(folder, 's1.jsonl');
    writeFileSync(path, `${JSON.stringify({ type: 'ai-title', aiTitle: 'Configured' })}\n`);
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      overrides: { transcript_path: path },
      env: { HOME: join(sandbox.root, 'user'), CLAUDE_CONFIG_DIR: configFolder },
    });
    expect(sessionIn(sandbox, 's1').title).toBe('Configured');
  });

  it('ignores a transcript outside ~/.claude/projects', () => {
    const sandbox = createSandbox();
    const { path } = transcriptIn(sandbox, [{ type: 'ai-title', aiTitle: 'Elsewhere' }]);
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      overrides: { transcript_path: path },
      env: { HOME: join(sandbox.root, 'someone-else') },
    });
    expect(sessionIn(sandbox, 's1').title).toBeNull();
  });

  it('records the session without a title when its transcript cannot be read', () => {
    const sandbox = createSandbox();
    const userHome = join(sandbox.root, 'user');
    const result = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      overrides: { transcript_path: join(userHome, '.claude', 'projects', 'missing.jsonl') },
      env: { HOME: userHome },
    });
    expect(result.status).toBe(0);
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', title: null });
    expect(existsSync(join(sandbox.home, 'errors.log'))).toBe(false);
  });

  it('records the Claude Code process id the hook runs under', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: { CLAUDE_PID: '4242' },
    });
    expect(sessionIn(sandbox, 's1').claudePid).toBe(4242);
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
    expect(sessionIn(sandbox, 's1').claudePid).toBeNull();
  });
});
