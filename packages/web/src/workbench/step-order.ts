import type { StepStatus } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';

export type StepOrder = 'added' | 'state';

export type StatusOfStep = (item: PlanItem) => StepStatus;

export function parseStepOrder(raw: string | null): StepOrder {
  return raw === 'state' ? 'state' : 'added';
}

const stateRanks: Readonly<Record<StepStatus, number>> = {
  'needs-you': 0,
  'in-progress': 0,
  paused: 1,
  waiting: 2,
  done: 3,
};

export function stepsByState(items: readonly PlanItem[], statusOf: StatusOfStep): PlanItem[] {
  return items.toSorted((left, right) => stateRanks[statusOf(left)] - stateRanks[statusOf(right)]);
}

export function stepGroupOf(item: PlanItem, order: StepOrder, statusOf: StatusOfStep): number {
  return order === 'state' ? stateRanks[statusOf(item)] : 0;
}

export function stepsInOrder(
  items: readonly PlanItem[],
  order: StepOrder,
  statusOf: StatusOfStep,
): readonly PlanItem[] {
  return order === 'state' ? stepsByState(items, statusOf) : items;
}
