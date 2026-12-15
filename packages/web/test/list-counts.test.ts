import type { StepQueueMark } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { listCountsOf, listsSeenAfter } from '../src/workbench/list-counts.ts';

function step(id: number, overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    id,
    cardId: 1,
    listId: 1,
    position: id,
    text: `Step ${String(id)}`,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
    ...overrides,
  };
}

const doneAt = (time: string, doneBy = 's1') => ({ done: true, doneAt: time, doneBy });

describe('the counts of a list', () => {
  it('count steps in progress and in the queue, not paused ones', () => {
    const steps = [
      step(1, { startedAt: 't1' }),
      step(2, { startedAt: 't1', pausedAt: 't2' }),
      step(3),
      step(4),
      step(5, { listId: 2, startedAt: 't1' }),
    ];
    const marks = new Map<number, StepQueueMark>([
      [3, { kind: 'queued', place: 1 }],
      [4, { kind: 'not-taken' }],
    ]);
    expect(listCountsOf(1, steps, marks, {}, 'user')).toEqual({
      inProgress: 1,
      queued: 1,
      doneUnseen: 0,
    });
  });

  it('count the steps a session did since the list was seen, not those the user did', () => {
    const steps = [step(1, doneAt('t1')), step(2, doneAt('t3')), step(3, doneAt('t3', 'user'))];
    const unseen = (seen: Record<string, string>) =>
      listCountsOf(1, steps, new Map(), seen, 'user').doneUnseen;
    expect(unseen({ 1: 't2' })).toBe(1);
    expect(unseen({ 1: '' })).toBe(2);
    expect(unseen({})).toBe(0);
  });
});

describe('remembering which lists were seen', () => {
  const steps = [step(1, doneAt('t1')), step(2, { listId: 2, ...doneAt('t5') })];

  it('takes everything done before a list is first met as seen', () => {
    expect(listsSeenAfter({}, [1, 2, 3], [1], steps)).toEqual({ 1: 't1', 2: 't5', 3: '' });
  });

  it('moves on only for the lists shown', () => {
    expect(listsSeenAfter({ 1: '', 2: '' }, [1, 2], [2], steps)).toEqual({ 1: '', 2: 't5' });
  });

  it('keeps the same memory when nothing new was done', () => {
    const seen = { 1: 't1', 2: 't5' };
    expect(listsSeenAfter(seen, [1, 2], [1, 2], steps)).toBe(seen);
  });
});
