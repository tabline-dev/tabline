import type { StepQueueMark } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { listCountsOf } from '../src/workbench/list-counts.ts';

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
    doneUnseen: false,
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
    expect(listCountsOf(1, steps, marks, 'user')).toEqual({
      inProgress: 1,
      queued: 1,
      doneUnseen: 0,
    });
  });

  it('count the steps a session did that were not shown yet, not those the user did', () => {
    const steps = [
      step(1, doneAt('t1')),
      step(2, { ...doneAt('t3'), doneUnseen: true }),
      step(3, { ...doneAt('t3', 'user'), doneUnseen: true }),
    ];
    expect(listCountsOf(1, steps, new Map(), 'user').doneUnseen).toBe(1);
  });
});
