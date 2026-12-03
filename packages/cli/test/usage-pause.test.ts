import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { databasePath, openDatabase, pauseSession, updateCard } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { shellQuote } from '../src/shell-quote.ts';
import { manualPauseReason } from '../src/statusline/usage-text.ts';
import { sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const utc = { TZ: 'UTC' };
const inOneHour = Math.floor(Date.now() / 1000 / 60) * 60 + 3600;
const resetIso = new Date(inOneHour * 1000).toISOString();
const resetClock =
  resetIso.slice(0, 10) === new Date().toISOString().slice(0, 10)
    ? resetIso.slice(11, 16)
    : `${resetIso.slice(11, 16)} on ${resetIso.slice(0, 10)}`;

function statusInput(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    hook_event_name: 'Status',
    session_id: 's1',
    cwd: '/work/app',
    model: { id: 'claude-opus-5-5', display_name: 'Opus' },
    cost: { total_cost_usd: 1.25 },
    context_window: { used_percentage: 37 },
    rate_limits: {
      five_hour: { used_percentage: 82.4, resets_at: inOneHour },
      seven_day: { used_percentage: 41, resets_at: inOneHour + 86_400 },
    },
    ...overrides,
  });
}

function withDatabase<T>(sandbox: Sandbox, work: (db: ReturnType<typeof openDatabase>) => T): T {
  const db = openDatabase(databasePath(sandbox.home));
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function sessionOnCardWithThreshold(pauseAtPercent: number | null): Sandbox {
  const sandbox = createSandbox();
  sandbox.run(['card', 'new', 'Fix login']);
  sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
    env: { TRK_CARD_ID: '1' },
  });
  withDatabase(sandbox, (db) => updateCard(db, 1, { pauseAtPercent }));
  return sandbox;
}

function outputOf(stdout: string): unknown {
  return stdout.trim() === '' ? null : JSON.parse(stdout);
}

describe('trk statusline', () => {
  it('prints both usage windows', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['statusline'], { stdin: statusInput() });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('5h 82% · 7d 41%\n');
  });

  it('leaves out a window the status line does not report', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['statusline'], {
      stdin: statusInput({
        rate_limits: { seven_day: { used_percentage: 41, resets_at: inOneHour } },
      }),
    });
    expect(result.stdout).toBe('7d 41%\n');
  });

  it('records the usage snapshot for the board', () => {
    const sandbox = createSandbox();
    sandbox.run(['statusline'], { stdin: statusInput() });
    const usage = withDatabase(sandbox, (db) =>
      db.prepare('SELECT five_hour_percent, five_hour_resets_at FROM usage_snapshot').get(),
    );
    expect(usage).toEqual({
      five_hour_percent: 82.4,
      five_hour_resets_at: new Date(inOneHour * 1000).toISOString(),
    });
  });

  it('records the context use and cost of a session the hooks know', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    sandbox.run(['statusline'], { stdin: statusInput() });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ contextPercent: 37, costUsd: 1.25 });
  });

  it('says when the session is paused', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    withDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    expect(sandbox.run(['statusline'], { stdin: statusInput() }).stdout).toBe(
      '5h 82% · 7d 41% · paused\n',
    );
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['a JSON array', '[]'],
    ['empty input', ''],
  ])('prints nothing and succeeds on %s', (_, stdin) => {
    const sandbox = createSandbox();
    expect(sandbox.run(['statusline'], { stdin })).toEqual({ status: 0, stdout: '', stderr: '' });
  });
});

describe('trk statusline --install', () => {
  const mainPath = realpathSync(fileURLToPath(new URL('../src/main.ts', import.meta.url)));
  const ours = {
    type: 'command',
    command: `${shellQuote(process.execPath)} ${shellQuote(mainPath)} statusline`,
  };

  function userHome(sandbox: Sandbox): string {
    return join(sandbox.root, 'user');
  }

  function settingsPath(sandbox: Sandbox): string {
    return join(userHome(sandbox), '.claude', 'settings.json');
  }

  function install(sandbox: Sandbox, flags: readonly string[] = [], env: NodeJS.ProcessEnv = {}) {
    return sandbox.run(['statusline', '--install', ...flags], {
      env: { HOME: userHome(sandbox), ...env },
    });
  }

  function writeSettings(sandbox: Sandbox, settings: unknown, path = settingsPath(sandbox)): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(settings));
  }

  function settingsOf(path: string): unknown {
    return JSON.parse(readFileSync(path, 'utf8'));
  }

  it('adds the status line by absolute paths to the Claude Code settings and says what it wrote', () => {
    const sandbox = createSandbox();
    writeSettings(sandbox, { model: 'opus', hooks: {} });
    const result = install(sandbox);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(settingsPath(sandbox));
    expect(result.stdout).toContain(JSON.stringify(ours.command));
    expect(result.stdout).toContain('absolute paths');
    expect(settingsOf(settingsPath(sandbox))).toEqual({
      model: 'opus',
      hooks: {},
      statusLine: ours,
    });
  });

  it('writes a command that runs without trk on PATH', () => {
    const sandbox = createSandbox();
    install(sandbox);
    const result = spawnSync('/bin/sh', ['-c', ours.command], {
      input: JSON.stringify({
        rate_limits: { five_hour: { used_percentage: 5, resets_at: inOneHour } },
      }),
      encoding: 'utf8',
      env: { PATH: '/nonexistent', TRK_HOME: sandbox.home },
    });
    expect(result.stdout).toBe('5h 5%\n');
  });

  it('writes to the settings in CLAUDE_CONFIG_DIR when it is set', () => {
    const sandbox = createSandbox();
    const configDir = join(sandbox.root, 'claude-config');
    expect(install(sandbox, [], { CLAUDE_CONFIG_DIR: configDir }).status).toBe(0);
    expect(settingsOf(join(configDir, 'settings.json'))).toEqual({ statusLine: ours });
    expect(existsSync(settingsPath(sandbox))).toBe(false);
  });

  it('creates the settings file when there is none', () => {
    const sandbox = createSandbox();
    expect(install(sandbox).status).toBe(0);
    expect(settingsOf(settingsPath(sandbox))).toEqual({ statusLine: ours });
  });

  it('refuses to replace another status line', () => {
    const sandbox = createSandbox();
    const theirs = { type: 'command', command: '~/bin/my-line' };
    writeSettings(sandbox, { statusLine: theirs });
    const result = install(sandbox);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^trk: .*~\/bin\/my-line.*--replace/);
    expect(settingsOf(settingsPath(sandbox))).toEqual({ statusLine: theirs });
  });

  it('replaces another status line when told to', () => {
    const sandbox = createSandbox();
    writeSettings(sandbox, { statusLine: { type: 'command', command: '~/bin/my-line' } });
    expect(install(sandbox, ['--replace']).status).toBe(0);
    expect(settingsOf(settingsPath(sandbox))).toEqual({ statusLine: ours });
  });

  it('replaces the bare trk statusline command without being told to', () => {
    const sandbox = createSandbox();
    writeSettings(sandbox, { statusLine: { type: 'command', command: 'trk statusline' } });
    expect(install(sandbox).status).toBe(0);
    expect(settingsOf(settingsPath(sandbox))).toEqual({ statusLine: ours });
  });

  it('writes through a symlinked settings file and keeps its mode', () => {
    const sandbox = createSandbox();
    const dotfile = join(sandbox.root, 'dotfiles', 'claude-settings.json');
    writeSettings(sandbox, { model: 'opus' }, dotfile);
    chmodSync(dotfile, 0o600);
    mkdirSync(dirname(settingsPath(sandbox)), { recursive: true });
    symlinkSync(dotfile, settingsPath(sandbox));
    expect(install(sandbox).status).toBe(0);
    expect(lstatSync(settingsPath(sandbox)).isSymbolicLink()).toBe(true);
    expect(settingsOf(dotfile)).toEqual({ model: 'opus', statusLine: ours });
    expect(statSync(dotfile).mode & 0o777).toBe(0o600);
    expect(readdirSync(dirname(dotfile))).toEqual(['claude-settings.json']);
  });

  it('takes its own earlier command from another Node as installed and updates it', () => {
    const sandbox = createSandbox();
    const earlier = `/old/node/bin/node ${shellQuote(mainPath)} statusline`;
    writeSettings(sandbox, { statusLine: { type: 'command', command: earlier } });
    expect(install(sandbox).status).toBe(0);
    expect(settingsOf(settingsPath(sandbox))).toEqual({ statusLine: ours });
  });

  it('leaves settings it cannot read alone', () => {
    const sandbox = createSandbox();
    mkdirSync(dirname(settingsPath(sandbox)), { recursive: true });
    writeFileSync(settingsPath(sandbox), '{ broken');
    const result = install(sandbox);
    expect(result.status).toBe(1);
    expect(readFileSync(settingsPath(sandbox), 'utf8')).toBe('{ broken');
  });

  it('writes nothing when the status line is already installed', () => {
    const sandbox = createSandbox();
    writeSettings(sandbox, { statusLine: ours });
    const result = install(sandbox);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('already');
  });
});

describe('pausing a session at the usage limit of its card', () => {
  const reason = `Usage is at 82% of the 5-hour limit (pause at 80%). Stop working now and wait; the board resumes you after the reset at ${resetClock}.`;
  const promptReason = `Usage is at 82% of the 5-hour limit (pause at 80%). The board resumes the session after ${resetClock}. To go on now, raise the pause threshold on the board or run: trk session resume --force`;

  it('lets tool calls through while usage is below the threshold', () => {
    const sandbox = sessionOnCardWithThreshold(90);
    sandbox.run(['statusline'], { stdin: statusInput() });
    const result = sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { env: utc });
    expect(result).toMatchObject({ status: 0, stdout: '' });
    expect(sessionIn(sandbox, 's1').state).not.toBe('paused');
  });

  it('lets tool calls through when the card has no threshold', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    sandbox.run(['statusline'], { stdin: statusInput() });
    expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { env: utc }).stdout).toBe('');
  });

  it('denies a tool call and pauses the session until the reset once the threshold is reached', () => {
    const sandbox = sessionOnCardWithThreshold(80);
    sandbox.run(['statusline'], { stdin: statusInput() });
    const result = sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { env: utc });
    expect(result.status).toBe(0);
    expect(outputOf(result.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'paused',
      pauseReason: 'usage',
      pausedUntil: new Date(inOneHour * 1000).toISOString(),
    });
  });

  it('blocks a prompt once the threshold is reached', () => {
    const sandbox = sessionOnCardWithThreshold(80);
    sandbox.run(['statusline'], { stdin: statusInput() });
    const result = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      env: utc,
    });
    expect(outputOf(result.stdout)).toEqual({ decision: 'block', reason: promptReason });
    expect(sessionIn(sandbox, 's1').state).toBe('paused');
  });

  it('keeps the session paused when the agent stops after the denial', () => {
    const sandbox = sessionOnCardWithThreshold(80);
    sandbox.run(['statusline'], { stdin: statusInput() });
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { env: utc });
    sendHook(sandbox, 'stop', 'stop', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('paused');
  });

  it('lets work go on once the window has reset', () => {
    const sandbox = sessionOnCardWithThreshold(80);
    const pastReset = Math.floor(Date.now() / 1000) - 60;
    sandbox.run(['statusline'], {
      stdin: statusInput({
        rate_limits: { five_hour: { used_percentage: 95, resets_at: pastReset } },
      }),
    });
    expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { env: utc }).stdout).toBe('');
  });

  it('works again on a prompt once the threshold is no longer reached', () => {
    const sandbox = sessionOnCardWithThreshold(80);
    withDatabase(sandbox, (db) => pauseSession(db, 's1', 'usage', '2026-01-01T00:00:00.000Z'));
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'working',
      pauseReason: null,
      pausedUntil: null,
    });
  });

  it('pauses until the latest reset among the windows that reached the threshold', () => {
    const sandbox = sessionOnCardWithThreshold(80);
    const sevenDayReset = inOneHour + 86_400;
    sandbox.run(['statusline'], {
      stdin: statusInput({
        rate_limits: {
          five_hour: { used_percentage: 95, resets_at: inOneHour },
          seven_day: { used_percentage: 81, resets_at: sevenDayReset },
        },
      }),
    });
    const result = sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { env: utc });
    const until = new Date(sevenDayReset * 1000);
    expect(result.stdout).toContain('Usage is at 95% of the 5-hour limit');
    expect(result.stdout).toContain(
      `after the reset at ${until.toISOString().slice(11, 16)} on ${until.toISOString().slice(0, 10)}`,
    );
    expect(sessionIn(sandbox, 's1').pausedUntil).toBe(until.toISOString());
  });

  it('denies tool calls while the session is paused from the board', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    withDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    const tool = sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    expect(outputOf(tool.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: manualPauseReason,
      },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'paused', pauseReason: 'manual' });
  });

  it('lifts a pause from the board when the user types a prompt into the session', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    withDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    const prompt = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(prompt.stdout).not.toContain('block');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', pauseReason: null });
    expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1').stdout).toBe('');
  });

  it('ignores a tool call of a session it has never seen', () => {
    const sandbox = createSandbox();
    sandbox.run(['statusline'], { stdin: statusInput() });
    expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 'unknown')).toMatchObject({
      status: 0,
      stdout: '',
    });
  });
});

describe('trk session resume', () => {
  function pausedAtUsage(): Sandbox {
    const sandbox = sessionOnCardWithThreshold(80);
    sandbox.run(['statusline'], { stdin: statusInput() });
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    return sandbox;
  }

  it('lifts a pause from the board on the session of a card', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    withDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    const result = sandbox.run(['session', 'resume', '--card', '1']);
    expect(result).toMatchObject({ status: 0, stderr: '' });
    expect(result.stdout).toContain('Resumed session s1 of card #1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'idle', pauseReason: null });
  });

  it('lifts the pause of the session it runs in', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    withDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    const result = sandbox.run(['session', 'resume'], { env: { TRK_SESSION_ID: 's1' } });
    expect(result.status).toBe(0);
    expect(sessionIn(sandbox, 's1').state).toBe('idle');
  });

  it('refuses to lift a usage pause while usage is still at the threshold', () => {
    const sandbox = pausedAtUsage();
    const result = sandbox.run(['session', 'resume', '--card', '1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^trk: Usage is still at 82%.*--force/);
    expect(sessionIn(sandbox, 's1').state).toBe('paused');
  });

  it('lifts a usage pause with --force and lets the agent work until the next reset', () => {
    const sandbox = pausedAtUsage();
    expect(sandbox.run(['session', 'resume', '--card', '1', '--force']).status).toBe(0);
    expect(sessionIn(sandbox, 's1').state).toBe('idle');
    expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1').stdout).toBe('');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('pauses again at a later window after a forced resume', () => {
    const sandbox = pausedAtUsage();
    sandbox.run(['session', 'resume', '--card', '1', '--force']);
    sandbox.run(['statusline'], {
      stdin: statusInput({
        rate_limits: { five_hour: { used_percentage: 90, resets_at: inOneHour + 18_000 } },
      }),
    });
    expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1').stdout).toContain('deny');
  });

  it('says so when the session is not paused', () => {
    const sandbox = sessionOnCardWithThreshold(null);
    const result = sandbox.run(['session', 'resume', '--card', '1']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('is not paused');
  });
});
