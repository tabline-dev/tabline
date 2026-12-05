import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addNote,
  attachSessionToCard,
  createCard,
  databasePath,
  deleteNote,
  ensureProject,
  openDatabase,
  pauseSession,
  SessionNotFound,
  setCardStatus,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  cardAttachedNotice,
  cardContextReminder,
  contextLimit,
  continueInProgressInstruction,
  unattachedContext,
} from '../src/hooks/handle-hook.ts';
import { parseHookInput } from '../src/hooks/hook-input.ts';
import {
  contextOf,
  fixtureDir,
  fixtureNames,
  recordedSessionId,
  sendHook,
  sessionIn,
} from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

describe('recorded hook payloads', () => {
  it.each(fixtureNames())('%s parses', (file) => {
    expect(parseHookInput(readFileSync(join(fixtureDir, file), 'utf8')).sessionId).not.toBe('');
  });
});

describe('the plugin hooks', () => {
  const pluginHooks = fileURLToPath(new URL('../../../plugin/hooks/hooks.json', import.meta.url));

  it('does not run trk when a subagent stops', () => {
    const config = JSON.parse(readFileSync(pluginHooks, 'utf8')) as { hooks: object };
    expect(Object.keys(config.hooks)).not.toContain('SubagentStop');
  });

  it.each([
    ['PreToolUse', 'trk hook pre-tool-use'],
    ['PostToolUse', 'trk hook post-tool-use'],
    ['PostToolUseFailure', 'trk hook post-tool-use-failure'],
    ['PermissionDenied', 'trk hook permission-denied'],
    ['Interrupt', 'trk hook interrupt'],
    ['Notification', 'trk hook notification'],
    ['Stop', 'trk hook stop'],
  ])('runs trk on every %s', (hookEventName, command) => {
    const config: unknown = JSON.parse(readFileSync(pluginHooks, 'utf8'));
    expect(config).toMatchObject({
      hooks: {
        [hookEventName]: expect.arrayContaining([
          expect.objectContaining({
            hooks: [expect.objectContaining({ type: 'command', command })],
          }),
        ]) as unknown,
      },
    });
  });
});

describe('trk hook session-start', () => {
  it('tells an agent without a card how to get one', () => {
    const sandbox = createSandbox();
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(result.status).toBe(0);
    expect(contextOf(result.stdout)).toBe(unattachedContext);
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'idle', cardId: null });
  });

  it('records the folder the session started in, which later hooks do not change', () => {
    const sandbox = createSandbox();
    const subfolder = join(sandbox.project, 'packages', 'web');
    mkdirSync(subfolder, { recursive: true });
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      overrides: { cwd: subfolder },
    });
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(sessionIn(sandbox, 's1').cwd).toBe(subfolder);
  });

  it('exports the session id to the agent shell through CLAUDE_ENV_FILE', () => {
    const sandbox = createSandbox();
    const envFile = join(sandbox.root, 'claude-env');
    writeFileSync(envFile, '');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { CLAUDE_ENV_FILE: envFile },
    });
    expect(readFileSync(envFile, 'utf8')).toBe("export TRK_SESSION_ID='s1'\n");
  });

  it('writes a session id with a single quote safely to CLAUDE_ENV_FILE', () => {
    const sandbox = createSandbox();
    const envFile = join(sandbox.root, 'claude-env');
    writeFileSync(envFile, '');
    sendHook(sandbox, 'session-start', 'session-start-startup', "it's", {
      env: { CLAUDE_ENV_FILE: envFile },
    });
    expect(readFileSync(envFile, 'utf8')).toBe("export TRK_SESSION_ID='it'\\''s'\n");
  });

  it('attaches the card named by TRK_CARD_ID and shows its plan', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login', '--item', 'Reproduce']);
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TRK_CARD_ID: '1' },
      }).stdout,
    );
    expect(context).toContain('Tracker card #1: Fix login [in_progress]');
    expect(context).toContain('[ ] 1. Reproduce');
    expect(context.endsWith(cardContextReminder)).toBe(true);
  });

  it('numbers the recent notes it shows as the board does, counting a deleted one out', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    const db = openDatabase(databasePath(sandbox.home));
    try {
      for (const body of ['One', 'Two', 'Three', 'Four', 'Five']) addNote(db, 1, 'user', body);
      deleteNote(db, 1, 2);
    } finally {
      db.close();
    }
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TRK_CARD_ID: '1' },
      }).stdout,
    );
    expect(context).toMatch(
      /- note 2, [^\n]* UTC, you: Three\n- note 3, [^\n]*Four\n- note 4, [^\n]*Five/,
    );
    expect(context).not.toContain('One');
  });

  it('records the Claude arguments the tracker launched the session with', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CLAUDE_ARGS: '["--channels","plugin:telegram@claude-plugins-official"]' },
    });
    sendHook(sandbox, 'stop', 'stop', 's1');
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual([
      '--channels',
      'plugin:telegram@claude-plugins-official',
    ]);
  });

  it('keeps the recorded arguments when Claude is resumed outside the tracker', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CLAUDE_ARGS: '["--channels","x"]' },
    });
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1');
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual(['--channels', 'x']);
  });

  it.each(['', 'not json', '{"a":1}', '["ok",2]', 'null'])(
    'starts the session and records no arguments from a TRK_CLAUDE_ARGS of %j',
    (value) => {
      const sandbox = createSandbox();
      const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TRK_CLAUDE_ARGS: value },
      });
      expect(result.status).toBe(0);
      expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'idle', claudeArgs: null });
    },
  );

  it('keeps the card of a resumed session', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CARD_ID: '1' },
    });
    const resumed = sendHook(sandbox, 'session-start', 'session-start-resume', 's1');
    expect(contextOf(resumed.stdout)).toContain('Tracker card #1: Fix login');
  });
});

describe('trk hook session-start after /clear', () => {
  it('lists the in-progress cards of the project for an unattached session', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login', '--item', 'Reproduce', '--item', 'Patch']);
    sandbox.run(['card', 'new', 'Untouched']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CARD_ID: '1' },
    });
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 's2').stdout,
    );
    expect(context).toBe(
      `${unattachedContext}${continueInProgressInstruction}\n- #1 Fix login (1/2 done)`,
    );
  });

  it('keeps the plain instruction when no card is in progress', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Backlog only']);
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 's2').stdout,
    );
    expect(context).toBe(unattachedContext);
  });

  it('stays within the context limit with many in-progress cards', () => {
    const sandbox = createSandbox();
    const db = openDatabase(databasePath(sandbox.home));
    try {
      const projectId = ensureProject(db, sandbox.project).id;
      for (let number = 1; number <= 25; number += 1) {
        const title = `Card ${String(number)} ${'x'.repeat(500)}`;
        const card = createCard(db, { projectId, title, createdBy: 'user' });
        setCardStatus(db, card.id, 'in_progress');
      }
    } finally {
      db.close();
    }
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 'fresh').stdout,
    );
    expect(context).toContain('- #25 Card 25');
    expect(context.length).toBeLessThanOrEqual(contextLimit);
  });

  it('ignores a TRK_CARD_ID that is not a plain positive integer', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    for (const hint of ['0x1', '1e0', ' 1', '0']) {
      sendHook(sandbox, 'session-start', 'session-start-startup', `s${hint}`, {
        env: { TRK_CARD_ID: hint },
      });
      expect(sessionIn(sandbox, `s${hint}`).cardId).toBeNull();
    }
  });
});

describe('carrying the card over /clear', () => {
  const claude = { CLAUDE_PID: '4242' };
  const pane = { TMUX: '/tmp/tmux-1000/work,123,0', TMUX_PANE: '%3' };

  function takeCardOnS1(sandbox: Sandbox, env: NodeJS.ProcessEnv): void {
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...env, TRK_CARD_ID: '1' },
    });
  }

  function clearInto(
    sandbox: Sandbox,
    env: NodeJS.ProcessEnv,
    options: { readonly source?: string } = {},
  ) {
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env });
    return sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env,
      overrides: options.source === undefined ? {} : { source: options.source },
    });
  }

  it('attaches the new session to the card of the old one in the same Claude process', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    const result = clearInto(sandbox, claude);
    expect(contextOf(result.stdout)).toContain('Tracker card #1: Fix login');
    expect(sessionIn(sandbox, 's2').cardId).toBe(1);
  });

  it('gives the new session the icon of the old one, and lets it drop the icon later', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sandbox.run(['session', 'icon', '🧪'], { env: { TRK_SESSION_ID: 's1' } });
    clearInto(sandbox, claude);
    expect(sessionIn(sandbox, 's2').icon).toBe('🧪');
    sandbox.run(['session', 'icon', 'none'], { env: { TRK_SESSION_ID: 's2' } });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: claude });
    expect(sessionIn(sandbox, 's2').icon).toBeNull();
  });

  it('attaches by the tmux pane when the Claude process is unknown', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, pane);
    clearInto(sandbox, pane);
    expect(sessionIn(sandbox, 's2').cardId).toBe(1);
  });

  it('leaves the new session unattached when it runs in another Claude process', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: claude });
    const result = sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { CLAUDE_PID: '9999' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(contextOf(result.stdout)).toContain(unattachedContext);
  });

  it('leaves the new session unattached when the environment says nothing about the process', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, {});
    clearInto(sandbox, {});
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
  });

  it('leaves the new session unattached when the old one had no card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env: claude });
    clearInto(sandbox, claude);
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
  });

  it('leaves the new session unattached when the session end was not a clear', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', { env: claude });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: claude });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
  });

  it('leaves the new session unattached when it did not start from a clear', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    clearInto(sandbox, claude, { source: 'startup' });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
  });

  it('leaves the new session unattached when the handoff is older than a minute', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: claude });
    const db = openDatabase(databasePath(sandbox.home));
    db.exec(
      "UPDATE session_handoff SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-61 seconds')",
    );
    db.close();
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: claude });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
  });

  it('uses TRK_CARD_ID when nothing was handed over', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Other']);
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...claude, TRK_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBe(1);
  });

  it('does not reattach a done TRK_CARD_ID card after /clear', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    sandbox.run(['card', 'done', '1']);
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...claude, TRK_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('done');
  });

  it('still opens a done card named by TRK_CARD_ID on a fresh start', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    sandbox.run(['card', 'done', '1']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's2', {
      env: { TRK_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBe(1);
  });

  it('carries the card the session switched to over /clear, not the launch card', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sandbox.run(['card', 'new', 'Other']);
    sandbox.run(['card', 'take', '2'], { env: { TRK_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(2);
    const launchEnv = { ...claude, TRK_CARD_ID: '1' };
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: launchEnv });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: launchEnv });
    expect(sessionIn(sandbox, 's2').cardId).toBe(2);
  });

  it('does not carry a done card over /clear', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sandbox.run(['card', 'done', '1'], { env: { TRK_SESSION_ID: 's1' } });
    const result = clearInto(sandbox, claude);
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(contextOf(result.stdout)).toContain(unattachedContext);
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('done');
  });

  it('does not attach a card finished between the session end and the start', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: claude });
    sandbox.run(['card', 'done', '1']);
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: claude });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('done');
  });

  it('hands the card to one new session only', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    clearInto(sandbox, claude);
    sendHook(sandbox, 'session-start', 'session-start-clear', 's3', { env: claude });
    expect(sessionIn(sandbox, 's3').cardId).toBeNull();
  });
});

describe('recorded /clear sequence', () => {
  it('replays the recorded events and ends both sessions', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    const env = { TRK_CARD_ID: '1' };
    const startupId = recordedSessionId('session-start-startup');
    const clearId = recordedSessionId('session-start-clear');
    const replay: [string, string][] = [
      ['session-start', 'session-start-startup'],
      ['stop', 'stop'],
      ['session-end', 'session-end-clear'],
      ['session-start', 'session-start-clear'],
      ['session-start', 'session-start-compact'],
      ['session-start', 'session-start-resume'],
      ['session-end', 'session-end-prompt-input-exit'],
    ];
    for (const [event, fixture] of replay) {
      expect(sendHook(sandbox, event, fixture, recordedSessionId(fixture), { env }).status).toBe(0);
    }
    expect(sessionIn(sandbox, startupId).state).toBe('ended');
    expect(sessionIn(sandbox, clearId)).toMatchObject({ state: 'ended', cardId: 1 });
  });
});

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

describe('session state hooks', () => {
  it('marks the session as working when the user sends a prompt', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('marks the turn done after a stop and keeps the last assistant message', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'done',
      lastMessage: 'All tests pass',
    });
  });

  it('never cuts a character in half when it shortens the last assistant message', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: {
        last_assistant_message: `${'a'.repeat(498)}😀${'b'.repeat(10)}`,
        stop_hook_active: false,
      },
    });
    const message = sessionIn(sandbox, 's1').lastMessage ?? '';
    expect(message).toBe(`${'a'.repeat(498)}…`);
  });

  it('ignores a stop that a stop hook caused', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: true } });
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it.each([
    'permission_prompt',
    'elicitation_dialog',
    'agent_needs_input',
    'worker_permission_prompt',
    'elicitation_url_dialog',
  ])('marks the session as asking the user on notification %s', (notificationType) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1', {
      overrides: { notification_type: notificationType },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
  });

  it('keeps the question Claude asks apart from its last reply', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'asking',
      askingMessage: 'Claude needs your permission',
      lastMessage: 'All tests pass',
    });
  });

  it.each([
    ['pre-tool-use', 'pre-tool-use'],
    ['post-tool-use', 'post-tool-use'],
    ['post-tool-use-failure', 'post-tool-use-failure'],
    ['permission-denied', 'permission-denied'],
    ['subagent-stop', 'subagent-stop'],
  ])("keeps a session asking when a subagent's %s arrives", (event, fixture) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, event, fixture, 's1', { overrides: { agent_id: 'a1b2c3d4' } });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'asking',
      askingMessage: 'Claude needs your permission',
    });
  });

  it("keeps a session asking when the main agent's next tool call starts", () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
  });

  it('keeps a permission prompt asking while a parallel subagent works, until the permitted tool has run', () => {
    const sandbox = createSandbox();
    const subagent = { overrides: { agent_id: 'a1b2c3d4' } };
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', subagent);
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', subagent);
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', askingMessage: null });
  });

  it.each([
    ["auto mode denies the main agent's call", 'permission-denied'],
    ['permitted tool fails', 'post-tool-use-failure'],
  ])('leaves asking when the %s', (_, event) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, event, event, 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', askingMessage: null });
  });

  it('marks the turn done when the user denies the permission prompt', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'interrupt', 'interrupt', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'done', askingMessage: null });
  });

  it('marks the turn done when the user interrupts with Esc', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    sendHook(sandbox, 'interrupt', 'interrupt', 's1', { overrides: { reason: 'stop' } });
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('keeps a paused session paused when its turn is interrupted', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    const db = openDatabase(databasePath(sandbox.home));
    try {
      pauseSession(db, 's1', 'manual', null);
    } finally {
      db.close();
    }
    sendHook(sandbox, 'interrupt', 'interrupt', 's1', { overrides: { reason: 'stop' } });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'paused', pauseReason: 'manual' });
  });

  it('turns a session idle when Claude Code reports it idle after a done turn', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'idle',
      lastMessage: 'All tests pass',
    });
  });

  it('keeps a session asking when Claude Code reports it idle with the question open', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
  });

  it.each([
    ['pre-tool-use', 'pre-tool-use'],
    ['post-tool-use', 'post-tool-use'],
  ])(
    'marks a done session working again on %s while the main agent is silent',
    (event, fixture) => {
      const sandbox = createSandbox();
      sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
      const result = sendHook(sandbox, event, fixture, 's1');
      expect(result).toMatchObject({ status: 0, stdout: '' });
      expect(sessionIn(sandbox, 's1').state).toBe('working');
    },
  );

  it('leaves a done session done when a subagent such as the away summary stops', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
    sendHook(sandbox, 'subagent-stop', 'subagent-stop', 's1', { overrides: { agent_type: '' } });
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it("leaves asking once the main agent's permitted tool has run", () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it.each(['post-tool-use', 'subagent-stop'])('keeps a paused session paused on %s', (event) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    const db = openDatabase(databasePath(sandbox.home));
    try {
      pauseSession(db, 's1', 'manual', null);
    } finally {
      db.close();
    }
    sendHook(sandbox, event, event, 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'paused', pauseReason: 'manual' });
  });

  it('leaves an ended session ended on late tool activity', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('ended');
  });

  it('records no session from tool activity it has never seen start', () => {
    const sandbox = createSandbox();
    expect(sendHook(sandbox, 'post-tool-use', 'post-tool-use', 'unknown').status).toBe(0);
    expect(() => sessionIn(sandbox, 'unknown')).toThrow(SessionNotFound);
  });

  it('keeps the state on a notification that does not wait for the user', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1', {
      overrides: { notification_type: 'auth_success' },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('keeps the previous last message when a stop carries none', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: null, stop_hook_active: false },
    });
    expect(sessionIn(sandbox, 's1').lastMessage).toBe('All tests pass');
  });

  it('marks the session as ended when it closes', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('ended');
  });
});

describe('card context after the session started', () => {
  function bindInDatabase(sandbox: Sandbox, sessionId: string, cardId: number) {
    const db = openDatabase(databasePath(sandbox.home));
    try {
      attachSessionToCard(db, sessionId, cardId);
    } finally {
      db.close();
    }
  }

  it('gives a session bound to a card after it started the card on its next prompt, once', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'new', 'TG Bot', '--item', 'Write the plan']);
    bindInDatabase(sandbox, 's1', 1);
    const first = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(first.status).toBe(0);
    const output: unknown = JSON.parse(first.stdout);
    expect(output).toMatchObject({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit' } });
    const context = contextOf(first.stdout);
    expect(context.startsWith(cardAttachedNotice(1))).toBe(true);
    expect(context).toContain('Tracker card #1: TG Bot [in_progress]');
    expect(context).toContain('[ ] 1. Write the plan');
    expect(context.endsWith(cardContextReminder)).toBe(true);
    expect(sessionIn(sandbox, 's1').state).toBe('working');
    const second = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(second.stdout).toBe('');
  });

  it('gives nothing more on a prompt to a session that started with its card', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CARD_ID: '1' },
    });
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('gives nothing on a prompt to a session without a card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('gives nothing on the next prompt after the agent created its own card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'new', 'TG Bot'], { env: { TRK_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(1);
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('gives nothing on the next prompt after the agent took a card', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'TG Bot']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'take', '1'], { env: { TRK_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(1);
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('words the card given after start neutrally', () => {
    expect(cardAttachedNotice(7)).toBe(
      'This session works on tracker card #7. The card follows.\n\n',
    );
  });

  it('gives the new card when the session moves to another card', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'First']);
    sandbox.run(['card', 'new', 'Second']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CARD_ID: '1' },
    });
    bindInDatabase(sandbox, 's1', 2);
    const context = contextOf(
      sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout,
    );
    expect(context).toContain('Tracker card #2: Second');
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
      env: { ...otherClaude, TRK_CLAUDE_ARGS: '["--channels","x"]' },
    });
    expect(sessionIn(sandbox, 'session-b').claudeArgs).toBeNull();
  });

  it('does not attach the card the other session was launched for', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-b', {
      env: { ...otherClaude, TRK_CARD_ID: '1' },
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
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...before, TRK_CARD_ID: '1' },
    });
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: before });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: before });
    expect(sessionIn(sandbox, 's2')).toMatchObject({ cardId: 1, claudePid: 4242 });
  });

  it('treats a clear whose environment names no recorded session as the hook of another session', () => {
    const sandbox = createSandbox();
    const envFile = join(sandbox.root, 'claude-env');
    writeFileSync(envFile, '');
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...otherClaude, TRK_CARD_ID: '1', CLAUDE_ENV_FILE: envFile },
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
    sandbox.run(['card', 'new', 'Fix login']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...otherClaude, CLAUDE_CODE_SESSION_ID: 's1', TRK_CARD_ID: '1' },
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

describe('hook failures', () => {
  it('never fails the session on a broken payload and logs the error', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['hook', 'session-start'], { stdin: 'not json' });
    expect(result).toMatchObject({ status: 0, stdout: '' });
    expect(readFileSync(join(sandbox.home, 'errors.log'), 'utf8')).toContain('session-start');
  });

  it('logs and ignores an unknown event', () => {
    const sandbox = createSandbox();
    const result = sendHook(sandbox, 'teleport', 'stop', 's1');
    expect(result.status).toBe(0);
    expect(readFileSync(join(sandbox.home, 'errors.log'), 'utf8')).toContain(
      'Unknown hook event: teleport',
    );
  });
});
