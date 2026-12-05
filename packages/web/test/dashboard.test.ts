import { describe, expect, it } from 'vitest';
import {
  daySummaryOf,
  doneInRange,
  needsYouCountOf,
  rangeBoundsOf,
  upNextOf,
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

describe('upNextOf', () => {
  it('gives the next open step of each active card and skips done, backlog and finished plans', () => {
    const next = { id: 9, text: 'Write the migration', started: false };
    const cards = [
      summaryOf(1, { nextStep: next }),
      summaryOf(2, { status: 'done', nextStep: next }),
      summaryOf(3, { status: 'backlog', nextStep: next }),
      summaryOf(4),
    ];
    expect(upNextOf(cards)).toEqual([{ summary: cards[0], step: next }]);
  });

  it('puts cards that need you first, then working ones, then the rest by last activity', () => {
    const next = { id: 1, text: 'next', started: false };
    const cards = [
      summaryOf(1, {
        nextStep: next,
        sessionState: 'done',
        lastActivityAt: '2026-12-05T07:00:00Z',
      }),
      summaryOf(2, {
        nextStep: next,
        sessionState: 'working',
        lastActivityAt: '2026-12-01T07:00:00Z',
      }),
      summaryOf(3, {
        nextStep: next,
        lastActivityAt: '2026-12-05T09:00:00Z',
        sessionState: 'ended',
      }),
      summaryOf(4, {
        nextStep: next,
        sessionState: 'asking',
        lastActivityAt: '2026-12-01T07:00:00Z',
      }),
    ];
    expect(upNextOf(cards).map((entry) => entry.summary.card.id)).toEqual([4, 2, 3, 1]);
  });

  it('shows at most five cards', () => {
    const cards = [1, 2, 3, 4, 5, 6, 7].map((id) =>
      summaryOf(id, { nextStep: { id, text: 'next', started: false } }),
    );
    expect(upNextOf(cards)).toHaveLength(5);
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
