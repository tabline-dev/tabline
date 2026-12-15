import type { CardStatus, CardSummary, SessionState } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { agentsOf, groupCards, groupOf, groupTitles } from '../src/workbench/groups.ts';

function summary(
  id: number,
  status: CardStatus,
  sessionState: SessionState | null = null,
  options: { updatedAt?: string; lastActivityAt?: string } = {},
): CardSummary {
  const summary: Omit<CardSummary, 'currentSession'> = {
    card: {
      id,
      projectId: 1,
      title: `card ${String(id)}`,
      description: '',
      status,
      createdBy: 'user',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: options.updatedAt ?? '2026-12-01T10:00:00.000Z',
      autoSend: false,
      pauseAtPercent: null,
    },
    projectName: 'tracker',
    doneCount: 0,
    itemCount: 0,
    recentDoneSteps: [],
    latestDoneSteps: [],
    nextSteps: [],
    openStepCount: 0,
    pausedStepCount: 0,
    lastNote: null,
    latestSession:
      sessionState === null
        ? null
        : {
            id: `session-${String(id)}`,
            projectId: 1,
            cardId: id,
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
            state: sessionState,
            startedAt: '2026-12-01T10:00:00.000Z',
            runStartedAt: '2026-12-01T10:00:00.000Z',
            lastActivityAt: options.lastActivityAt ?? '2026-12-01T10:00:00.000Z',
            lastMessage: null,
          },
  };
  const { latestSession } = summary;
  return { ...summary, currentSession: latestSession?.state === 'ended' ? null : latestSession };
}

describe('groupOf', () => {
  it('puts a done card in done even when its session asks you something', () => {
    expect(groupOf(summary(1, 'done', 'asking'))).toBe('done');
  });

  it('puts a card whose session asks you something in needs-you', () => {
    expect(groupOf(summary(1, 'in_progress', 'asking'))).toBe('needs-you');
  });

  it('puts a card whose session finished its turn in ready', () => {
    expect(groupOf(summary(1, 'in_progress', 'done'))).toBe('ready');
    expect(groupOf(summary(2, 'backlog', 'done'))).toBe('ready');
    expect(groupOf(summary(3, 'done', 'done'))).toBe('done');
  });

  it('puts a card with a working session in working', () => {
    expect(groupOf(summary(1, 'in_progress', 'working'))).toBe('working');
  });

  it('puts a card whose session is paused in paused', () => {
    expect(groupOf(summary(1, 'in_progress', 'paused'))).toBe('paused');
    expect(groupOf(summary(2, 'done', 'paused'))).toBe('done');
  });

  it('puts a card whose finished session waits for its agents in working, not in ready', () => {
    const finished = summary(1, 'in_progress', 'done');
    const { latestSession } = finished;
    if (latestSession === null) throw new Error('no session');
    const waiting = { ...finished, latestSession: { ...latestSession, runningAgents: 2 } };
    expect(groupOf(waiting)).toBe('working');
    expect(agentsOf(waiting)).toBe(2);
    expect(agentsOf(finished)).toBe(0);
  });

  it('puts a backlog card with a working session in working', () => {
    expect(groupOf(summary(1, 'backlog', 'working'))).toBe('working');
  });

  it('puts an in-progress card with an idle, ended or missing session in idle', () => {
    expect(groupOf(summary(1, 'in_progress', 'idle'))).toBe('idle');
    expect(groupOf(summary(2, 'in_progress', 'ended'))).toBe('idle');
    expect(groupOf(summary(3, 'in_progress'))).toBe('idle');
  });

  it('puts a backlog card without an active session in backlog', () => {
    expect(groupOf(summary(1, 'backlog'))).toBe('backlog');
    expect(groupOf(summary(2, 'backlog', 'ended'))).toBe('backlog');
  });
});

describe('groupCards and groupTitles', () => {
  it('lists the groups from most to least urgent with a title each', () => {
    const groups = groupCards([
      summary(7, 'done'),
      summary(6, 'backlog'),
      summary(5, 'in_progress'),
      summary(4, 'in_progress', 'done'),
      summary(3, 'in_progress', 'paused'),
      summary(2, 'in_progress', 'working'),
      summary(1, 'in_progress', 'asking'),
    ]);
    expect(groups.map((group) => groupTitles[group.name])).toEqual([
      'Needs you',
      'Working',
      'Paused',
      'Ready',
      'Idle',
      'Backlog',
      'Done',
    ]);
  });
});

describe('groupCards', () => {
  it('drops empty groups and keeps the group order', () => {
    const groups = groupCards([
      summary(1, 'done'),
      summary(2, 'backlog'),
      summary(3, 'in_progress', 'working'),
    ]);
    expect(groups.map((group) => group.name)).toEqual(['working', 'backlog', 'done']);
  });

  it('returns no groups for no cards', () => {
    expect(groupCards([])).toEqual([]);
  });

  it('sorts a group newest first by session activity, falling back to the card update time', () => {
    const older = summary(1, 'in_progress', 'idle', { lastActivityAt: '2026-12-01T11:00:00.000Z' });
    const newer = summary(2, 'in_progress', 'idle', { lastActivityAt: '2026-12-01T12:00:00.000Z' });
    const withoutSession = summary(3, 'in_progress', null, {
      updatedAt: '2026-12-01T11:30:00.000Z',
    });
    const [group] = groupCards([older, newer, withoutSession]);
    expect(group?.cards.map((card) => card.card.id)).toEqual([2, 3, 1]);
  });

  it('breaks ties by the higher card id first', () => {
    const [group] = groupCards([
      summary(1, 'backlog'),
      summary(3, 'backlog'),
      summary(2, 'backlog'),
    ]);
    expect(group?.cards.map((card) => card.card.id)).toEqual([3, 2, 1]);
  });
});
