import type { PlanItem } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { parseStepOrder, stepsByState, stepsInOrder } from '../src/workbench/step-order.ts';

function step(position: number, state: 'open' | 'started' | 'done'): PlanItem {
  return {
    id: position * 10,
    cardId: 1,
    listId: 1,
    position,
    text: `Step ${String(position)}`,
    done: state === 'done',
    doneAt: state === 'done' ? '2026-12-03T10:00:00.000Z' : null,
    doneBy: state === 'done' ? 'user' : null,
    startedAt: state === 'open' ? null : '2026-12-03T09:00:00.000Z',
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  };
}

const mixed = [
  step(1, 'done'),
  step(2, 'open'),
  step(3, 'started'),
  step(4, 'done'),
  step(5, 'open'),
];
const positionsOf = (items: readonly PlanItem[]) => items.map((item) => item.position);

describe('stepsByState', () => {
  it('puts the step in progress first, then open steps, then done steps, each in stored order', () => {
    expect(positionsOf(stepsByState(mixed, false))).toEqual([3, 2, 5, 1, 4]);
  });

  it('puts a step paused with its session after steps in progress and before open steps', () => {
    expect(positionsOf(stepsByState(mixed, true))).toEqual([3, 2, 5, 1, 4]);
    expect(positionsOf(stepsByState([step(1, 'open'), step(2, 'started')], true))).toEqual([2, 1]);
  });

  it('treats a done step that was once started as done', () => {
    const finished = { ...step(1, 'started'), done: true };
    expect(positionsOf(stepsByState([finished, step(2, 'open')], false))).toEqual([2, 1]);
  });

  it('leaves the stored list unchanged', () => {
    const stored = [...mixed];
    stepsByState(stored, false);
    expect(stored).toEqual(mixed);
  });
});

describe('stepsInOrder', () => {
  it('keeps the stored order as added', () => {
    expect(stepsInOrder(mixed, 'added', false)).toBe(mixed);
  });

  it('orders by state when asked', () => {
    expect(positionsOf(stepsInOrder(mixed, 'state', false))).toEqual([3, 2, 5, 1, 4]);
  });
});

describe('parseStepOrder', () => {
  it('reads the stored order and falls back to as added', () => {
    expect(parseStepOrder('state')).toBe('state');
    expect(parseStepOrder('added')).toBe('added');
    expect(parseStepOrder(null)).toBe('added');
    expect(parseStepOrder('sideways')).toBe('added');
  });
});
