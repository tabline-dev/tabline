import type { Session } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { terminalActionOf } from '../src/terminal-action.ts';

function session(id: string, overrides: Partial<Session> = {}): Session {
  return {
    id,
    projectId: 1,
    cardId: 1,
    tmuxTarget: '%3',
    tmuxSocket: '/tmp/tmux-1000/default',
    tmuxServerPid: null,
    title: null,
    titleKind: null,
    claudePid: null,
    contextCardId: null,
    pausedUntil: null,
    pauseReason: null,
    contextPercent: null,
    costUsd: null,
    cwd: null,
    askingMessage: null,
    claudeArgs: null,
    icon: null,
    runningAgents: 0,
    state: 'idle',
    startedAt: '2026-11-27T12:00:00.000Z',
    runStartedAt: '2026-11-27T12:00:00.000Z',
    lastActivityAt: '2026-11-27T12:00:00.000Z',
    lastMessage: null,
    ...overrides,
  };
}

describe('terminalActionOf', () => {
  it('offers to start a session when the card has none', () => {
    expect(terminalActionOf([])).toEqual({ kind: 'start' });
  });

  it('opens the terminal of a live session in tmux', () => {
    expect(terminalActionOf([session('a')])).toEqual({ kind: 'open', sessionId: 'a' });
  });

  it('resumes here a live session without a tmux target', () => {
    expect(terminalActionOf([session('a', { tmuxTarget: null })])).toEqual({
      kind: 'resume-here',
      sessionId: 'a',
      busy: null,
    });
  });

  it.each(['working', 'asking'] as const)(
    'says when the session outside tmux is busy %s',
    (state) => {
      expect(terminalActionOf([session('a', { tmuxTarget: null, state })])).toEqual({
        kind: 'resume-here',
        sessionId: 'a',
        busy: state,
      });
    },
  );

  it('resumes here a live session whose tmux socket is unknown', () => {
    expect(terminalActionOf([session('a', { tmuxSocket: null })])).toEqual({
      kind: 'resume-here',
      sessionId: 'a',
      busy: null,
    });
  });

  it('resumes the latest session when all of them ended', () => {
    const sessions = [
      session('old', { state: 'ended', startedAt: '2026-11-26T12:00:00.000Z' }),
      session('new', { state: 'ended', startedAt: '2026-11-27T12:00:00.000Z' }),
    ];
    expect(terminalActionOf(sessions)).toEqual({ kind: 'resume', sessionId: 'new' });
  });

  it('prefers a live session over a newer ended one', () => {
    const sessions = [
      session('live', { startedAt: '2026-11-26T12:00:00.000Z' }),
      session('gone', { state: 'ended', startedAt: '2026-11-27T12:00:00.000Z' }),
    ];
    expect(terminalActionOf(sessions)).toEqual({ kind: 'open', sessionId: 'live' });
  });

  it('picks the newest live session when several are live', () => {
    const sessions = [
      session('first', { startedAt: '2026-11-26T12:00:00.000Z' }),
      session('second', { startedAt: '2026-11-27T12:00:00.000Z', tmuxTarget: null }),
    ];
    expect(terminalActionOf(sessions)).toEqual({
      kind: 'resume-here',
      sessionId: 'second',
      busy: null,
    });
  });
});
