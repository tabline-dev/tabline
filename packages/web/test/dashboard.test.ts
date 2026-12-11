import type { StepStatus } from '@tracker/core/step-status';
import { describe, expect, it } from 'vitest';
import {
  cardStepsOf,
  type DashboardPeriod,
  dashboardRowLimit,
  dashboardSectionsOf,
  doneHeadlineOf,
  doneInPeriod,
  headlineTextOf,
  parseDashboardPeriod,
  periodBoundsOf,
  rowsWithinLimit,
  stepProgressOf,
  upNextHeadlineOf,
  workedInPeriod,
} from '../src/workbench/dashboard.ts';
import { summaryOf } from './card-summaries.ts';

const now = new Date('2026-12-05T10:00:00+01:00');

function step(id: number, doneAt: string) {
  return { id, text: `step ${String(id)}`, doneAt };
}

describe('periodBoundsOf', () => {
  it('runs in the test setup on Berlin time', () => {
    expect(new Date('2026-12-05T00:00:00Z').getTimezoneOffset()).toBe(-60);
  });

  it('starts today at local midnight and ends at the next one', () => {
    expect(periodBoundsOf('today', now)).toEqual({
      start: Date.parse('2026-12-05T00:00:00+01:00'),
      end: Date.parse('2026-12-06T00:00:00+01:00'),
    });
  });

  it('gives yesterday as the local day before today', () => {
    expect(periodBoundsOf('yesterday', now)).toEqual({
      start: Date.parse('2026-12-04T00:00:00+01:00'),
      end: Date.parse('2026-12-05T00:00:00+01:00'),
    });
  });

  it('starts this week on the local Monday and ends at the end of today', () => {
    expect(periodBoundsOf('week', now)).toEqual({
      start: Date.parse('2026-11-30T00:00:00+01:00'),
      end: Date.parse('2026-12-06T00:00:00+01:00'),
    });
  });

  it('counts a Sunday as the last day of the week that began on Monday', () => {
    expect(periodBoundsOf('week', new Date('2026-12-06T22:00:00+01:00')).start).toBe(
      Date.parse('2026-11-30T00:00:00+01:00'),
    );
  });

  it('keeps this week to today alone on a Monday', () => {
    expect(periodBoundsOf('week', new Date('2026-12-07T09:00:00+01:00'))).toEqual(
      periodBoundsOf('today', new Date('2026-12-07T09:00:00+01:00')),
    );
  });

  it('keeps local midnights across a daylight saving change', () => {
    const afterSpringForward = new Date('2026-03-31T12:00:00+02:00');
    expect(periodBoundsOf('week', afterSpringForward).start).toBe(
      Date.parse('2026-03-30T00:00:00+02:00'),
    );
  });

  it('leaves All without bounds', () => {
    expect(periodBoundsOf('all', now)).toEqual({ start: -Infinity, end: Infinity });
  });
});

describe('parseDashboardPeriod', () => {
  it('reads a stored period and falls back to today for anything else', () => {
    expect(parseDashboardPeriod('week')).toBe('week');
    expect(parseDashboardPeriod('all')).toBe('all');
    expect(parseDashboardPeriod(null)).toBe('today');
    expect(parseDashboardPeriod('7 days')).toBe('today');
  });
});

describe('workedInPeriod', () => {
  const longAgo = '2026-11-01T10:00:00.000Z';

  it('counts a card changed in the period, as when a note or a step was added', () => {
    const card = summaryOf(1, { updatedAt: '2026-12-05T08:00:00+01:00' });
    expect(workedInPeriod(card, 'today', now)).toBe(true);
    expect(workedInPeriod(card, 'yesterday', now)).toBe(false);
  });

  it('counts a card whose session had a turn, a message or a state change in the period', () => {
    const card = summaryOf(1, {
      updatedAt: longAgo,
      sessionState: 'done',
      lastActivityAt: '2026-12-04T20:00:00+01:00',
    });
    expect(workedInPeriod(card, 'yesterday', now)).toBe(true);
    expect(workedInPeriod(card, 'today', now)).toBe(false);
  });

  it('counts a card with a step checked in the period even if it changed again since', () => {
    const card = summaryOf(1, {
      updatedAt: '2026-12-05T09:00:00+01:00',
      recentDoneSteps: [step(1, '2026-12-03T12:00:00+01:00')],
    });
    expect(workedInPeriod(card, 'yesterday', now)).toBe(false);
    expect(workedInPeriod(card, 'week', now)).toBe(true);
  });

  it('counts a card with a note written in the period', () => {
    const card = summaryOf(1, {
      updatedAt: longAgo,
      lastNote: { body: 'Ask about limits', createdAt: '2026-12-05T07:00:00+01:00' },
    });
    expect(workedInPeriod(card, 'today', now)).toBe(true);
  });

  it('leaves out a card untouched in the period, and counts every card under All', () => {
    const card = summaryOf(1, { updatedAt: longAgo });
    expect(workedInPeriod(card, 'week', now)).toBe(false);
    expect(workedInPeriod(card, 'all', now)).toBe(true);
  });
});

describe('cardStepsOf', () => {
  const open = (id: number, status: StepStatus = 'waiting') => ({
    id,
    text: `open ${String(id)}`,
    status,
  });

  it('gives the steps done in the period newest first, three at most, and counts the rest', () => {
    const card = summaryOf(1, {
      doneCount: 6,
      itemCount: 8,
      recentDoneSteps: [
        step(1, '2026-12-05T07:00:00+01:00'),
        step(2, '2026-12-05T08:00:00+01:00'),
        step(3, '2026-12-05T09:00:00+01:00'),
        step(4, '2026-12-05T09:30:00+01:00'),
        step(5, '2026-12-04T09:30:00+01:00'),
      ],
    });
    const steps = cardStepsOf(card, 'today', now);
    expect(steps.done.map((done) => done.id)).toEqual([4, 3, 2]);
    expect(steps.moreDoneCount).toBe(1);
  });

  it('gives under All the steps done last whenever they were, counting the rest of the plan', () => {
    const card = summaryOf(1, {
      doneCount: 9,
      itemCount: 12,
      recentDoneSteps: [step(7, '2026-12-05T07:00:00+01:00')],
      latestDoneSteps: [step(7, '2026-12-05T07:00:00+01:00'), step(6, '2026-10-01T07:00:00Z')],
    });
    const steps = cardStepsOf(card, 'all', now);
    expect(steps.done.map((done) => done.id)).toEqual([7, 6]);
    expect(steps.moreDoneCount).toBe(7);
  });

  it('gives the open steps as next, the one in progress first as the summary sends them', () => {
    const card = summaryOf(1, { nextSteps: [open(5, 'in-progress'), open(2), open(3)] });
    expect(cardStepsOf(card, 'today', now).next).toEqual([
      open(5, 'in-progress'),
      open(2),
      open(3),
    ]);
  });

  it('gives nothing done when no step was checked in the period', () => {
    const card = summaryOf(1, { recentDoneSteps: [step(1, '2026-12-01T07:00:00+01:00')] });
    expect(cardStepsOf(card, 'today', now)).toEqual({ done: [], moreDoneCount: 0, next: [] });
  });
});

describe('doneInPeriod', () => {
  it('takes the steps done in the local day, not the UTC one', () => {
    const cards = [
      summaryOf(1, {
        recentDoneSteps: [step(1, '2026-12-04T23:30:00.000Z'), step(2, '2026-12-04T22:30:00.000Z')],
      }),
    ];
    expect(doneInPeriod(cards, 'today', now).map((done) => done.steps.map((s) => s.id))).toEqual([
      [1],
    ]);
    expect(
      doneInPeriod(cards, 'yesterday', now).map((done) => done.steps.map((s) => s.id)),
    ).toEqual([[2]]);
  });

  it('groups steps by card and leaves out cards with nothing done in the range', () => {
    const cards = [
      summaryOf(1, { recentDoneSteps: [step(1, '2026-12-05T08:00:00.000Z')] }),
      summaryOf(2, { recentDoneSteps: [step(2, '2026-12-01T08:00:00.000Z')] }),
      summaryOf(3),
    ];
    expect(doneInPeriod(cards, 'today', now).map((done) => done.summary.card.id)).toEqual([1]);
    expect(doneInPeriod(cards, 'week', now).map((done) => done.summary.card.id)).toEqual([1, 2]);
  });

  it('gives under All the steps done last as well as the recent ones, each once', () => {
    const cards = [
      summaryOf(1, {
        recentDoneSteps: [step(1, '2026-12-05T08:00:00.000Z')],
        latestDoneSteps: [step(1, '2026-12-05T08:00:00.000Z'), step(2, '2026-10-01T08:00:00.000Z')],
      }),
    ];
    expect(doneInPeriod(cards, 'all', now).map((done) => done.steps.map((s) => s.id))).toEqual([
      [1, 2],
    ]);
  });

  it('puts the card with the latest finished step first', () => {
    const cards = [
      summaryOf(1, {
        recentDoneSteps: [step(1, '2026-12-05T07:00:00.000Z'), step(2, '2026-12-05T07:10:00.000Z')],
      }),
      summaryOf(2, { recentDoneSteps: [step(3, '2026-12-05T08:00:00.000Z')] }),
    ];
    expect(doneInPeriod(cards, 'today', now).map((done) => done.summary.card.id)).toEqual([2, 1]);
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
    expect(doneInPeriod(cards, 'today', now).map((done) => done.cardFinished)).toEqual([
      true,
      false,
    ]);
    expect(doneInPeriod(cards, 'yesterday', now).map((done) => done.cardFinished)).toEqual([
      false,
      false,
    ]);
  });
});

describe('dashboardSectionsOf', () => {
  const idsOf = (
    cards: Parameters<typeof dashboardSectionsOf>[0],
    period: DashboardPeriod = 'all',
  ) => {
    const sections = dashboardSectionsOf(cards, period, now);
    return {
      needsYou: sections.needsYou.map((summary) => summary.card.id),
      upNext: sections.upNext.map((summary) => summary.card.id),
    };
  };

  it('gives every active card, with or without an open step, and skips done and backlog cards', () => {
    const cards = [
      summaryOf(1, { nextSteps: [{ id: 9, text: 'Write the migration', status: 'waiting' }] }),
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

  it('leaves out a card whose working list has nothing open, though other lists do', () => {
    const cards = [
      summaryOf(1, { doneCount: 4, itemCount: 4 }),
      summaryOf(2, { doneCount: 1, itemCount: 5 }),
      summaryOf(3, { itemCount: 1, nextSteps: [{ id: 9, text: 'Hold it', status: 'paused' }] }),
      summaryOf(4),
    ];
    expect(idsOf(cards)).toEqual({ needsYou: [], upNext: [4, 3] });
  });

  it('shows every active card however many there are', () => {
    const cards = [1, 2, 3, 4, 5, 6, 7].map((id) => summaryOf(id));
    expect(dashboardSectionsOf(cards, 'all', now).upNext).toHaveLength(7);
  });

  it('puts a card in Needs you when a next step needs you, whatever its latest session does', () => {
    const cards = [
      summaryOf(1, {
        sessionState: 'working',
        nextSteps: [{ id: 9, text: 'Pick the cache', status: 'needs-you' }],
      }),
      summaryOf(2, {
        sessionState: 'working',
        nextSteps: [{ id: 8, text: 'Wire it', status: 'in-progress' }],
      }),
    ];
    expect(idsOf(cards)).toEqual({ needsYou: [1], upNext: [2] });
  });

  it('keeps in Up next only the cards worked in the period but every card that needs you', () => {
    const cards = [
      summaryOf(1, { sessionState: 'working', lastActivityAt: '2026-12-05T09:00:00+01:00' }),
      summaryOf(2, { sessionState: 'done', lastActivityAt: '2026-12-02T09:00:00+01:00' }),
      summaryOf(3, { sessionState: 'asking', lastActivityAt: '2026-11-02T09:00:00+01:00' }),
    ];
    expect(idsOf(cards, 'today')).toEqual({ needsYou: [3], upNext: [1] });
    expect(idsOf(cards, 'week')).toEqual({ needsYou: [3], upNext: [1, 2] });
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

describe('rowsWithinLimit', () => {
  const rows = [1, 2, 3, 4, 5, 6, 7, 8];

  it('shows five rows and counts the rest', () => {
    expect(dashboardRowLimit).toBe(5);
    expect(rowsWithinLimit(rows, false)).toEqual({ shown: [1, 2, 3, 4, 5], hiddenCount: 3 });
  });

  it('shows every row once the rest is asked for', () => {
    expect(rowsWithinLimit(rows, true)).toEqual({ shown: rows, hiddenCount: 0 });
  });

  it('hides nothing when the rows fit', () => {
    expect(rowsWithinLimit([1, 2, 3, 4, 5], false)).toEqual({
      shown: [1, 2, 3, 4, 5],
      hiddenCount: 0,
    });
  });
});

describe('doneHeadlineOf', () => {
  it('counts the steps done', () => {
    expect(doneHeadlineOf(12)).toBe('12 steps done');
    expect(doneHeadlineOf(1)).toBe('1 step done');
  });
});

describe('upNextHeadlineOf', () => {
  it('names the first open step and counts the other open steps of the plan', () => {
    const summary = summaryOf(1, {
      doneCount: 3,
      itemCount: 9,
      openStepCount: 6,
      nextSteps: [
        { id: 5, text: 'Wire it', status: 'in-progress' },
        { id: 6, text: 'Test it', status: 'waiting' },
      ],
    });
    expect(upNextHeadlineOf(summary)).toEqual({ text: 'next: Wire it', tail: '5 more' });
    expect(headlineTextOf(upNextHeadlineOf(summary))).toBe('next: Wire it, 5 more');
  });

  it('names only the step when it is the last open one', () => {
    const summary = summaryOf(1, {
      doneCount: 1,
      itemCount: 2,
      nextSteps: [{ id: 5, text: 'Ship it', status: 'waiting' }],
    });
    expect(upNextHeadlineOf(summary)).toEqual({ text: 'next: Ship it', tail: null });
    expect(headlineTextOf(upNextHeadlineOf(summary))).toBe('next: Ship it');
  });

  it('falls back to the last note on one line, or says there is no plan yet', () => {
    expect(
      upNextHeadlineOf(
        summaryOf(1, { lastNote: { body: 'Rewrite the\nintro', createdAt: '2026-12-05T09:00Z' } }),
      ),
    ).toEqual({ text: 'Rewrite the intro', tail: null });
    expect(upNextHeadlineOf(summaryOf(1))).toEqual({ text: 'No plan yet', tail: null });
  });

  it('counts the working list open steps, not the steps of other lists', () => {
    const summary = summaryOf(1, {
      doneCount: 2,
      itemCount: 9,
      openStepCount: 3,
      nextSteps: [{ id: 5, text: 'Wire it', status: 'waiting' }],
    });
    expect(upNextHeadlineOf(summary)).toEqual({ text: 'next: Wire it', tail: '2 more' });
  });

  it('names the first step that is not paused and leaves paused ones out of the count', () => {
    const summary = summaryOf(1, {
      itemCount: 6,
      openStepCount: 2,
      pausedStepCount: 3,
      nextSteps: [
        { id: 5, text: 'Wire it', status: 'waiting' },
        { id: 6, text: 'Hold it', status: 'paused' },
      ],
    });
    expect(upNextHeadlineOf(summary)).toEqual({ text: 'next: Wire it', tail: '1 more' });
  });

  it('counts the paused steps when every open step of the working list is paused', () => {
    const summary = summaryOf(1, {
      itemCount: 4,
      pausedStepCount: 4,
      nextSteps: [{ id: 6, text: 'Hold it', status: 'paused' }],
    });
    expect(upNextHeadlineOf(summary)).toEqual({ text: '4 steps paused', tail: null });
    expect(
      upNextHeadlineOf(
        summaryOf(1, {
          itemCount: 1,
          pausedStepCount: 1,
          nextSteps: [{ id: 6, text: 'Hold it', status: 'paused' }],
        }),
      ),
    ).toEqual({ text: '1 step paused', tail: null });
  });
});
