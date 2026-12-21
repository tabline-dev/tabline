import { render, screen } from '@testing-library/react';
import type { Session } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { SessionHistory } from '../src/components/SessionHistory.tsx';
import { dateTime } from '../src/time.ts';

function session(overrides: Partial<Session>): Session {
  return {
    id: 'aaaaaaaa-0000-4000-8000-000000000000',
    projectId: 1,
    cardId: 1,
    tmuxTarget: null,
    tmuxSocket: null,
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
    state: 'ended',
    startedAt: '2026-11-27T10:00:00.000Z',
    runStartedAt: '2026-11-27T10:00:00.000Z',
    lastActivityAt: '2026-11-27T10:30:00.000Z',
    lastMessage: null,
    ...overrides,
  };
}

describe('SessionHistory', () => {
  it('shows the icon of a session before its id', () => {
    render(<SessionHistory sessions={[session({ icon: '🧪' })]} />);
    const id = screen.getByText('aaaaaaaa');
    const icon = id.previousElementSibling;
    expect(icon?.className).toBe('session-icon');
    expect(icon?.textContent).toBe('🧪');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
  });

  it('folds the sessions into a closed disclosure that counts them', () => {
    render(<SessionHistory sessions={[session({}), session({ id: 'bbbbbbbb' })]} />);
    const summary = screen.getByText('Sessions (2)');
    expect(summary.tagName).toBe('SUMMARY');
    expect(summary.closest('details')?.open).toBe(false);
  });

  it('says no session has worked on the card when there are none', () => {
    render(<SessionHistory sessions={[]} />);
    expect(screen.getByText('No session has worked on this card.')).toBeDefined();
  });

  it('lists the newest session first without reordering the given array', () => {
    const sessions = [
      session({
        id: 'old00000-0000-4000-8000-000000000000',
        startedAt: '2026-11-26T09:00:00.000Z',
      }),
      session({
        id: 'new00000-0000-4000-8000-000000000000',
        startedAt: '2026-11-27T09:00:00.000Z',
      }),
    ];
    render(<SessionHistory sessions={sessions} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('new00000');
    expect(items[1]?.textContent).toContain('old00000');
    expect(sessions[0]?.id).toBe('old00000-0000-4000-8000-000000000000');
  });

  it('shows the badge, times, tmux target and last message of a session', () => {
    const working = session({
      state: 'working',
      tmuxTarget: 'tabline-1',
      lastMessage: 'Patched the cookie path',
    });
    render(<SessionHistory sessions={[working]} />);
    expect(screen.getByText('Working')).toBeDefined();
    expect(screen.getByText('aaaaaaaa')).toBeDefined();
    expect(
      screen.getByText(
        `started ${dateTime(working.startedAt)} · last activity ${dateTime(working.lastActivityAt)} · tmux tabline-1`,
      ),
    ).toBeDefined();
    expect(screen.getByText('Patched the cookie path')).toBeDefined();
  });

  it('leaves out the tmux target and the message line when a session has neither', () => {
    render(<SessionHistory sessions={[session({ lastMessage: '' })]} />);
    expect(screen.getByText(/last activity/).textContent).not.toContain('tmux');
    expect(document.querySelectorAll('.session-meta')).toHaveLength(1);
  });
});
