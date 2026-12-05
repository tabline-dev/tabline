import { describe, expect, it } from 'vitest';
import {
  dashboardSectionsOf,
  daySummaryOf,
  doneInRange,
  needsYouCountOf,
  rangeBoundsOf,
  stepLineOf,
  stepProgressOf,
} from '../src/workbench/dashboard.ts';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const now = new Date('2026-12-05T10:00:00+01:00');

function step(id: number, doneAt: string) {
  return { id, text: `step ${String(id)}`, doneAt };
}

describe('rangeBoundsOf', () => {
  it('runs in the test setup on Berlin time', () => {
    expect(new Date('2026-12-05T00:00:00Z').getTimezoneOffset()).toBe(-60);
  });

  it('starts today at local midnight and ends at the next one', () => {
    expect(rangeBoundsOf('today', now)).toEqual({
      start: Date.parse('2026-12-05T00:00:00+01:00'),
      end: Date.parse('2026-12-06T00:00:00+01:00'),
    });
  });

  it('gives yesterday as the local day before today', () => {
    expect(rangeBoundsOf('yesterday', now)).toEqual({
      start: Date.parse('2026-12-04T00:00:00+01:00'),
      end: Date.parse('2026-12-05T00:00:00+01:00'),
    });
  });

  it('gives seven days as today and the six local days before it', () => {
    expect(rangeBoundsOf('week', now)).toEqual({
      start: Date.parse('2026-11-29T00:00:00+01:00'),
      end: Date.parse('2026-12-06T00:00:00+01:00'),
    });
  });

  it('keeps local midnights across a daylight saving change', () => {
    const afterSpringForward = new Date('2026-03-31T12:00:00+02:00');
    expect(rangeBoundsOf('week', afterSpringForward).start).toBe(
      Date.parse('2026-03-25T00:00:00+01:00'),
    );
  });
});

describe('doneInRange', () => {
  it('takes the steps done in the local day, not the UTC one', () => {
    const cards = [
      summaryOf(1, {
        recentDoneSteps: [step(1, '2026-12-04T23:30:00.000Z'), step(2, '2026-12-04T22:30:00.000Z')],
      }),
    ];
    expect(doneInRange(cards, 'today', now).map((done) => done.steps.map((s) => s.id))).toEqual([
      [1],
    ]);
    expect(doneInRange(cards, 'yesterday', now).map((done) => done.steps.map((s) => s.id))).toEqual(
      [[2]],
    );
  });

  it('groups steps by card and leaves out cards with nothing done in the range', () => {
    const cards = [
      summaryOf(1, { recentDoneSteps: [step(1, '2026-12-05T08:00:00.000Z')] }),
      summaryOf(2, { recentDoneSteps: [step(2, '2026-12-01T08:00:00.000Z')] }),
      summaryOf(3),
    ];
    expect(doneInRange(cards, 'today', now).map((done) => done.summary.card.id)).toEqual([1]);
    expect(doneInRange(cards, 'week', now).map((done) => done.summary.card.id)).toEqual([1, 2]);
  });

  it('puts the card with the latest finished step first', () => {
    const cards = [
      summaryOf(1, {
        recentDoneSteps: [step(1, '2026-12-05T07:00:00.000Z'), step(2, '2026-12-05T07:10:00.000Z')],
      }),
      summaryOf(2, { recentDoneSteps: [step(3, '2026-12-05T08:00:00.000Z')] }),
    ];
    expect(doneInRange(cards, 'today', now).map((done) => done.summary.card.id)).toEqual([2, 1]);
  });

  it('marks a done card finished in the range when its last step was done in the range', () => {
    const finishing = [step(1, '2026-12-04T09:00:00.000Z'), step(2, '2026-12-05T08:00:00.000Z')];
    const cards = [
      summaryOf(1, { status: 'done', doneCount: 2, itemCount: 2, recentDoneSteps: finishing }),
      summaryOf(2, {
        status: 'in_progress',
        doneCount: 1,
        itemCount: 2,
        recentDoneSteps: finishing,
      }),
    ];
    expect(doneInRange(cards, 'today', now).map((done) => done.cardFinished)).toEqual([
      true,
      false,
    ]);
    expect(doneInRange(cards, 'yesterday', now).map((done) => done.cardFinished)).toEqual([
      false,
      false,
    ]);
  });
});

describe('dashboardSectionsOf', () => {
  const idsOf = (cards: Parameters<typeof dashboardSectionsOf>[0]) => {
    const sections = dashboardSectionsOf(cards);
    return {
      needsYou: sections.needsYou.map((summary) => summary.card.id),
      upNext: sections.upNext.map((summary) => summary.card.id),
    };
  };

  it('gives every active card, with or without an open step, and skips done and backlog cards', () => {
    const cards = [
      summaryOf(1, { nextStep: { id: 9, text: 'Write the migration', started: false } }),
      summaryOf(2, { status: 'done' }),
      summaryOf(3, { status: 'backlog' }),
      summaryOf(4),
    ];
    expect(idsOf(cards)).toEqual({ needsYou: [], upNext: [4, 1] });
  });

  it('puts the cards that need you apart, then working ones, then the rest by last activity', () => {
    const cards = [
      summaryOf(1, { sessionState: 'done', lastActivityAt: '2026-12-05T07:00:00Z' }),
      summaryOf(2, { sessionState: 'working', lastActivityAt: '2026-12-01T07:00:00Z' }),
      summaryOf(3, { sessionState: 'ended', lastActivityAt: '2026-12-05T09:00:00Z' }),
      summaryOf(4, { sessionState: 'asking', lastActivityAt: '2026-12-01T07:00:00Z' }),
      summaryOf(5, { sessionState: 'asking', lastActivityAt: '2026-12-02T07:00:00Z' }),
      summaryOf(6, { sessionState: 'paused', lastActivityAt: '2026-12-04T07:00:00Z' }),
    ];
    expect(idsOf(cards)).toEqual({ needsYou: [5, 4], upNext: [2, 3, 1, 6] });
  });

  it('shows every active card however many there are', () => {
    const cards = [1, 2, 3, 4, 5, 6, 7].map((id) => summaryOf(id));
    expect(dashboardSectionsOf(cards).upNext).toHaveLength(7);
  });
});

describe('stepProgressOf', () => {
  it('counts the done steps against all the steps of the plan', () => {
    expect(stepProgressOf(summaryOf(1, { doneCount: 7, itemCount: 12 }))).toEqual({
      doneCount: 7,
      totalCount: 12,
      percent: 58,
      text: '7 / 12 steps',
    });
  });

  it('speaks of a one-step plan in the singular', () => {
    expect(stepProgressOf(summaryOf(1, { doneCount: 0, itemCount: 1 }))?.text).toBe('0 / 1 step');
  });

  it('gives no progress to a card without a plan', () => {
    expect(stepProgressOf(summaryOf(1))).toBeNull();
  });
});

describe('stepLineOf', () => {
  it('names the started step as the one in progress and any other open step as next', () => {
    expect(stepLineOf({ id: 1, text: 'Wire it', started: true })).toBe('Now: Wire it');
    expect(stepLineOf({ id: 1, text: 'Wire it', started: false })).toBe('Next: Wire it');
    expect(stepLineOf(null)).toBeNull();
  });
});

describe('needsYouCountOf', () => {
  it('counts the cards that wait for you and the waiting sessions without a card', () => {
    const cards = [
      summaryOf(1, { sessionState: 'asking' }),
      summaryOf(2, { sessionState: 'working' }),
    ];
    const sessions = [
      sessionSummaryOf('a', { state: 'asking' }),
      sessionSummaryOf('b', { state: 'asking', cardId: 1 }),
      sessionSummaryOf('c', { state: 'done' }),
    ];
    expect(needsYouCountOf(cards, sessions)).toBe(2);
  });
});

describe('daySummaryOf', () => {
  const today = (stepCounts: readonly number[]) =>
    doneInRange(
      stepCounts.map((count, index) =>
        summaryOf(index + 1, {
          recentDoneSteps: Array.from({ length: count }, (_, stepIndex) =>
            step(index * 10 + stepIndex, '2026-12-05T08:00:00.000Z'),
          ),
        }),
      ),
      'today',
      now,
    );

  it('says calmly when nothing is done and nothing needs you', () => {
    expect(daySummaryOf([], 0)).toBe('Nothing done yet today. Nothing needs you.');
  });

  it('counts the steps and cards done today and the things that need you', () => {
    expect(daySummaryOf(today([4, 2]), 1)).toBe(
      '6 steps done on 2 cards today. 1 thing needs you.',
    );
  });

  it('speaks of one step on one card and several things in the singular and plural', () => {
    expect(daySummaryOf(today([1]), 3)).toBe('1 step done on 1 card today. 3 things need you.');
  });
});
