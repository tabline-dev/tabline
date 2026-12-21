import { setSessionIcon } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { unattachedContext } from '../src/hooks/handle-hook.ts';
import {
  clearInto,
  contextOf,
  createCardIn,
  inDatabase,
  recordedSessionId,
  sendHook,
  sessionIn,
  takeCardOnS1,
} from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

describe('carrying the card over /clear', () => {
  const claude = { CLAUDE_PID: '4242' };
  const pane = { TMUX: '/tmp/tmux-1000/work,123,0', TMUX_PANE: '%3' };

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
    inDatabase(sandbox, (db) => setSessionIcon(db, 's1', '🧪'));
    clearInto(sandbox, claude);
    expect(sessionIn(sandbox, 's2').icon).toBe('🧪');
    inDatabase(sandbox, (db) => setSessionIcon(db, 's2', null));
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
    inDatabase(sandbox, (db) => {
      db.exec(
        "UPDATE session_handoff SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-61 seconds')",
      );
    });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: claude });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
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
    createCardIn(sandbox, 'Fix login');
    const env = { TABLINE_CARD_ID: '1' };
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
