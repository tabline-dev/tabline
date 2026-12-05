import type { CardStatus, CardSummary, SessionState } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import {
  newlyWaiting,
  newlyWaitingSessionsWithoutCard,
  nextWaitingCardId,
  pageTitle,
  readySessionsWithoutCard,
  waitingCards,
  waitingSessionsWithoutCard,
} from '../src/workbench/attention.ts';
import { sessionSummaryOf } from './session-summaries.ts';

function summary(
  id: number,
  sessionState: SessionState | null,
  status: CardStatus = 'in_progress',
  lastActivityAt = '2026-12-01T10:00:00.000Z',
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
      updatedAt: '2026-12-01T10:00:00.000Z',
      autoSend: false,
      pauseAtPercent: null,
    },
    projectName: 'tracker',
    doneCount: 0,
    itemCount: 0,
    recentDoneSteps: [],
    nextStep: null,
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
            state: sessionState,
            startedAt: '2026-12-01T10:00:00.000Z',
            lastActivityAt,
            lastMessage: null,
          },
  };
  const { latestSession } = summary;
  return { ...summary, currentSession: latestSession?.state === 'ended' ? null : latestSession };
}

function ids(summaries: readonly CardSummary[]): number[] {
  return summaries.map((entry) => entry.card.id);
}

describe('waitingCards', () => {
  it('returns only cards in needs-you, in group order', () => {
    const cards = [
      summary(1, 'asking', 'in_progress', '2026-12-01T10:00:00.000Z'),
      summary(2, 'working'),
      summary(3, 'asking', 'in_progress', '2026-12-01T12:00:00.000Z'),
      summary(4, 'asking', 'done'),
    ];
    expect(ids(waitingCards(cards))).toEqual([3, 1]);
  });

  it('returns nothing when no card waits', () => {
    expect(waitingCards([summary(1, 'idle')])).toEqual([]);
  });

  it('leaves out a card whose session only finished its turn', () => {
    expect(waitingCards([summary(1, 'done')])).toEqual([]);
  });
});

describe('pageTitle', () => {
  it('shows the bare name when nothing waits', () => {
    expect(pageTitle(0)).toBe('tracker');
  });

  it('prefixes the number of waiting cards', () => {
    expect(pageTitle(3)).toBe('(3) tracker');
  });
});

describe('newlyWaiting', () => {
  it('reports nothing without a previous snapshot', () => {
    expect(newlyWaiting(null, [summary(1, 'asking')])).toEqual([]);
  });

  it('reports a card that changed from working to waiting', () => {
    expect(ids(newlyWaiting([summary(1, 'working')], [summary(1, 'asking')]))).toEqual([1]);
  });

  it('does not report a card that stays waiting', () => {
    expect(newlyWaiting([summary(1, 'asking')], [summary(1, 'asking')])).toEqual([]);
  });

  it('reports a card created already waiting', () => {
    expect(
      ids(newlyWaiting([summary(1, 'idle')], [summary(1, 'idle'), summary(2, 'asking')])),
    ).toEqual([2]);
  });

  it('does not report a card whose session finished its turn without asking', () => {
    expect(newlyWaiting([summary(1, 'working')], [summary(1, 'done')])).toEqual([]);
  });

  it('does not report a card that stopped waiting', () => {
    expect(newlyWaiting([summary(1, 'asking')], [summary(1, 'working')])).toEqual([]);
  });
});

describe('nextWaitingCardId', () => {
  const waiting = [summary(5, 'asking'), summary(7, 'asking'), summary(9, 'asking')];

  it('returns the waiting card after the active one', () => {
    expect(nextWaitingCardId(waiting, 5)).toBe(7);
  });

  it('cycles back to the first after the last', () => {
    expect(nextWaitingCardId(waiting, 9)).toBe(5);
  });

  it('returns the first waiting card when the active card is not waiting or absent', () => {
    expect(nextWaitingCardId(waiting, 2)).toBe(5);
    expect(nextWaitingCardId(waiting, null)).toBe(5);
  });

  it('returns null when nothing waits', () => {
    expect(nextWaitingCardId([], 1)).toBeNull();
  });
});

describe('readySessionsWithoutCard', () => {
  it('returns the sessions without a card whose turn is done', () => {
    const sessions = [
      sessionSummaryOf('loose-done', { state: 'done' }),
      sessionSummaryOf('bound-done', { state: 'done', cardId: 4 }),
      sessionSummaryOf('loose-asking', { state: 'asking' }),
    ];
    expect(readySessionsWithoutCard(sessions).map((summary) => summary.session.id)).toEqual([
      'loose-done',
    ]);
  });
});

describe('waitingSessionsWithoutCard', () => {
  it('returns the waiting sessions that have no card', () => {
    const sessions = [
      sessionSummaryOf('loose-waiting', { state: 'asking' }),
      sessionSummaryOf('bound-waiting', { state: 'asking', cardId: 4 }),
      sessionSummaryOf('loose-working', { state: 'working' }),
      sessionSummaryOf('loose-done', { state: 'done' }),
    ];
    expect(waitingSessionsWithoutCard(sessions).map((entry) => entry.session.id)).toEqual([
      'loose-waiting',
    ]);
  });
});

describe('newlyWaitingSessionsWithoutCard', () => {
  const sessionIds = (sessions: readonly { session: { id: string } }[]) =>
    sessions.map((entry) => entry.session.id);

  it('reports nothing without a previous snapshot', () => {
    expect(
      newlyWaitingSessionsWithoutCard(null, [sessionSummaryOf('a', { state: 'asking' })]),
    ).toEqual([]);
  });

  it('reports a session without a card that started waiting', () => {
    expect(
      sessionIds(
        newlyWaitingSessionsWithoutCard(
          [sessionSummaryOf('a', { state: 'working' })],
          [sessionSummaryOf('a', { state: 'asking' })],
        ),
      ),
    ).toEqual(['a']);
  });

  it('reports a new session without a card that is already waiting', () => {
    expect(
      sessionIds(newlyWaitingSessionsWithoutCard([], [sessionSummaryOf('a', { state: 'asking' })])),
    ).toEqual(['a']);
  });

  it('does not report a session that keeps waiting', () => {
    const waitingSession = sessionSummaryOf('a', { state: 'asking' });
    expect(newlyWaitingSessionsWithoutCard([waitingSession], [{ ...waitingSession }])).toEqual([]);
  });

  it('leaves sessions with a card to the card notifications', () => {
    expect(
      newlyWaitingSessionsWithoutCard(
        [sessionSummaryOf('a', { state: 'working', cardId: 4 })],
        [sessionSummaryOf('a', { state: 'asking', cardId: 4 })],
      ),
    ).toEqual([]);
  });
});
