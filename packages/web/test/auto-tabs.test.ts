import { describe, expect, it } from 'vitest';
import { cardsToAutoOpen } from '../src/workbench/auto-tabs.ts';
import { summaryOf } from './card-summaries.ts';

const working = (id: number, sessionId = `session-${String(id)}`) =>
  summaryOf(id, { sessionState: 'working', sessionId });
const waiting = (id: number, lastActivityAt = '2026-12-01T10:00:00.000Z') =>
  summaryOf(id, { sessionState: 'asking', lastActivityAt });

describe('cardsToAutoOpen on the first load', () => {
  it('opens every card that needs you or works, in group order, when no tabs were stored', () => {
    const cards = [
      working(1),
      summaryOf(2, { sessionState: 'idle' }),
      waiting(3, '2026-12-01T09:00:00.000Z'),
      waiting(4, '2026-12-01T11:00:00.000Z'),
      summaryOf(5, { status: 'backlog' }),
      summaryOf(6, { status: 'done', sessionState: 'working' }),
    ];
    expect(cardsToAutoOpen(null, cards, false)).toEqual([4, 3, 1]);
  });

  it('opens nothing when tabs were stored before', () => {
    expect(cardsToAutoOpen(null, [working(1), waiting(2)], true)).toEqual([]);
  });

  it('opens the cards of every space', () => {
    const cards = [working(1), summaryOf(2, { sessionState: 'working', projectId: 2 })];
    expect([...cardsToAutoOpen(null, cards, false)].sort()).toEqual([1, 2]);
  });
});

describe('cardsToAutoOpen on a later snapshot', () => {
  it('opens a card whose session starts working or starts needing you', () => {
    const previous = [summaryOf(1), summaryOf(2, { sessionState: 'idle' }), summaryOf(3)];
    const next = [working(1), waiting(2), summaryOf(3)];
    expect(cardsToAutoOpen(previous, next, true)).toEqual([2, 1]);
  });

  it('opens a card that moves from working to needing you', () => {
    expect(cardsToAutoOpen([working(1)], [waiting(1)], true)).toEqual([1]);
  });

  it('leaves a card alone while it stays in the same group with the same session', () => {
    expect(cardsToAutoOpen([working(1), waiting(2)], [working(1), waiting(2)], true)).toEqual([]);
  });

  it('leaves a card alone when its session finishes its turn', () => {
    const next = [summaryOf(1, { sessionState: 'done' })];
    expect(cardsToAutoOpen([working(1)], next, true)).toEqual([]);
  });

  it('opens a card whose new session is live with its turn done', () => {
    const next = [summaryOf(1, { sessionState: 'done', sessionId: 'fresh' })];
    expect(cardsToAutoOpen([summaryOf(1)], next, true)).toEqual([1]);
  });

  it('leaves a card alone when its session goes idle or ends', () => {
    const next = [summaryOf(1, { sessionState: 'idle' }), summaryOf(2, { sessionState: 'ended' })];
    expect(cardsToAutoOpen([working(1), waiting(2)], next, true)).toEqual([]);
  });

  it('opens a card that gets a new session, even while it keeps working', () => {
    expect(cardsToAutoOpen([working(1, 'a')], [working(1, 'b')], true)).toEqual([1]);
  });

  it('opens a card whose new session is live but idle', () => {
    const next = [summaryOf(1, { sessionState: 'idle', sessionId: 'fresh' })];
    expect(cardsToAutoOpen([summaryOf(1)], next, true)).toEqual([1]);
  });

  it('leaves a card alone whose new session has already ended', () => {
    const next = [summaryOf(1, { sessionState: 'ended', sessionId: 'fresh' })];
    expect(cardsToAutoOpen([summaryOf(1)], next, true)).toEqual([]);
  });

  it('leaves a done card alone whatever its session does', () => {
    const next = [summaryOf(1, { status: 'done', sessionState: 'working', sessionId: 'fresh' })];
    expect(cardsToAutoOpen([summaryOf(1, { status: 'done' })], next, true)).toEqual([]);
  });

  it('opens a card that appears already working', () => {
    expect(cardsToAutoOpen([], [working(7)], true)).toEqual([7]);
  });
});
