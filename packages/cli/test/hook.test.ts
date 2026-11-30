import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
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
import { createSandbox } from './sandbox.ts';

describe('recorded hook payloads', () => {
  it.each(fixtureNames())('%s parses', (file) => {
    expect(parseHookInput(readFileSync(join(fixtureDir, file), 'utf8')).sessionId).not.toBe('');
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
    for (let number = 1; number <= 25; number += 1) {
      sandbox.run(['card', 'new', `Card ${String(number)} ${'x'.repeat(500)}`]);
      sendHook(sandbox, 'session-start', 'session-start-startup', `s${String(number)}`, {
        env: { TRK_CARD_ID: String(number) },
      });
    }
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 'fresh').stdout,
    );
    expect(context.length).toBeLessThanOrEqual(contextLimit);
  }, 60_000);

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

  it('waits for the user after a stop and keeps the last assistant message', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'waiting_for_you',
      lastMessage: 'All tests pass',
    });
  });

  it('ignores a stop that a stop hook caused', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: true } });
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('marks the session as waiting on a permission prompt', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('waiting_for_you');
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
