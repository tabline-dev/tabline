import { type CardSessionFacts, stepStatusOf } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import {
  parseStepFilter,
  parseStepOrder,
  stepsByState,
  stepsInOrder,
  stepsWithStatus,
} from '../src/workbench/step-order.ts';

type StepState = 'open' | 'started' | 'paused' | 'done';

function step(position: number, state: StepState): PlanItem {
  return {
    id: position * 10,
    cardId: 1,
    listId: 1,
    position,
    text: `Step ${String(position)}`,
    done: state === 'done',
    doneAt: state === 'done' ? '2026-12-03T10:00:00.000Z' : null,
    doneBy: state === 'done' ? 'user' : null,
    startedAt: state === 'open' || state === 'paused' ? null : '2026-12-03T09:00:00.000Z',
    pausedAt: state === 'paused' ? '2026-12-03T09:30:00.000Z' : null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  };
}

const working: CardSessionFacts = { state: 'working', openQuestion: false };
const paused: CardSessionFacts = { state: 'paused', openQuestion: false };
const statusWith = (session: CardSessionFacts) => (item: PlanItem) => stepStatusOf(item, session);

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
    expect(positionsOf(stepsByState(mixed, statusWith(working)))).toEqual([3, 2, 5, 1, 4]);
  });

  it('puts a paused step after steps in progress and before open steps', () => {
    expect(positionsOf(stepsByState(mixed, statusWith(paused)))).toEqual([3, 2, 5, 1, 4]);
    const steps = [step(1, 'open'), step(2, 'paused'), step(3, 'started')];
    expect(positionsOf(stepsByState(steps, statusWith(working)))).toEqual([3, 2, 1]);
  });

  it('treats a done step that was once started as done', () => {
    const finished = { ...step(1, 'started'), done: true };
    expect(positionsOf(stepsByState([finished, step(2, 'open')], statusWith(working)))).toEqual([
      2, 1,
    ]);
  });

  it('leaves the stored list unchanged', () => {
    const stored = [...mixed];
    stepsByState(stored, statusWith(working));
    expect(stored).toEqual(mixed);
  });
});

describe('stepsInOrder', () => {
  it('keeps the stored order as added', () => {
    expect(stepsInOrder(mixed, 'added', statusWith(working))).toBe(mixed);
  });

  it('orders by state when asked', () => {
    expect(positionsOf(stepsInOrder(mixed, 'state', statusWith(working)))).toEqual([3, 2, 5, 1, 4]);
  });
});

describe('stepsWithStatus', () => {
  const steps = [...mixed, step(6, 'paused')];

  it('keeps every step for All', () => {
    expect(stepsWithStatus(steps, 'all', statusWith(working))).toBe(steps);
  });

  it('keeps only the steps with the chosen status', () => {
    expect(positionsOf(stepsWithStatus(steps, 'waiting', statusWith(working)))).toEqual([2, 5]);
    expect(positionsOf(stepsWithStatus(steps, 'done', statusWith(working)))).toEqual([1, 4]);
    expect(positionsOf(stepsWithStatus(steps, 'paused', statusWith(working)))).toEqual([6]);
    expect(positionsOf(stepsWithStatus(steps, 'paused', statusWith(paused)))).toEqual([3, 6]);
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

describe('parseStepFilter', () => {
  it('reads the stored filter and falls back to All', () => {
    expect(parseStepFilter('needs-you')).toBe('needs-you');
    expect(parseStepFilter('in-progress')).toBe('in-progress');
    expect(parseStepFilter(null)).toBe('all');
    expect(parseStepFilter('someday')).toBe('all');
  });
});
