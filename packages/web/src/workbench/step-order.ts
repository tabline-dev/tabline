import { type StepStatus, stepStatuses } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';

export type StepOrder = 'added' | 'state';

export type StepFilter = 'all' | StepStatus;

export const stepFilters: readonly StepFilter[] = ['all', ...stepStatuses];

export type StatusOfStep = (item: PlanItem) => StepStatus;

export function parseStepOrder(raw: string | null): StepOrder {
  return raw === 'state' ? 'state' : 'added';
}

export function parseStepFilter(raw: string | null): StepFilter {
  return stepFilters.find((filter) => filter === raw) ?? 'all';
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

export function stepsWithStatus(
  items: readonly PlanItem[],
  filter: StepFilter,
  statusOf: StatusOfStep,
): readonly PlanItem[] {
  return filter === 'all' ? items : items.filter((item) => statusOf(item) === filter);
}
