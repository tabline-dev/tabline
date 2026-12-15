import { render, screen } from '@testing-library/react';
import type { Session } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { badgeOf, SessionBadge } from '../src/components/SessionBadge.tsx';

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 'd0dc0497-3a45-4f31-894c-3240e2de2244',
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
    state: 'working',
    startedAt: '2026-11-27T12:00:00.000Z',
    runStartedAt: '2026-11-27T12:00:00.000Z',
    lastActivityAt: '2026-11-27T12:21:00.000Z',
    lastMessage: null,
    ...overrides,
  };
}

describe('badgeOf', () => {
  it.each([
    ['working', 'Working', 'working'],
    ['asking', 'Asking you', 'asking'],
    ['done', 'Ready', 'ready'],
    ['idle', 'Idle', 'idle'],
    ['ended', 'Ended', 'none'],
  ] as const)('labels the %s state as %s', (state, label, tone) => {
    expect(badgeOf(session({ state }))).toEqual({ label, tone });
  });

  it('labels a finished session as working while its agents are', () => {
    expect(badgeOf(session({ state: 'done', runningAgents: 3 }))).toEqual({
      label: 'Working, 3 agents at work',
      tone: 'working',
    });
    expect(badgeOf(session({ state: 'asking', runningAgents: 3 })).tone).toBe('asking');
    expect(badgeOf(session({ state: 'ended', runningAgents: 3 })).tone).toBe('none');
  });

  it('labels a card without sessions as having none', () => {
    expect(badgeOf(null)).toEqual({ label: 'No session', tone: 'none' });
  });
});

describe('SessionBadge', () => {
  it('shows when a session outside tmux was last heard from', () => {
    render(<SessionBadge session={session({ tmuxTarget: null, state: 'idle' })} />);
    expect(screen.getByText(/last signal \d{2}:\d{2}/)).toBeDefined();
  });

  it('does not show a last signal for a session in tmux', () => {
    render(<SessionBadge session={session()} />);
    expect(screen.queryByText(/last signal/)).toBeNull();
  });

  it('does not show a last signal for an ended session', () => {
    render(<SessionBadge session={session({ tmuxTarget: null, state: 'ended' })} />);
    expect(screen.queryByText(/last signal/)).toBeNull();
  });
});
