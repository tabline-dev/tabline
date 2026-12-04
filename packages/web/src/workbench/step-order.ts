import type { PlanItem } from '@tracker/core/types';

export type StepOrder = 'added' | 'state';

export function parseStepOrder(raw: string | null): StepOrder {
  return raw === 'state' ? 'state' : 'added';
}

function stateRank(item: PlanItem, sessionPaused: boolean): number {
  if (item.done) return 3;
  if (item.startedAt === null) return 2;
  return sessionPaused ? 1 : 0;
}

export function stepsByState(items: readonly PlanItem[], sessionPaused: boolean): PlanItem[] {
  return items.toSorted(
    (left, right) => stateRank(left, sessionPaused) - stateRank(right, sessionPaused),
  );
}

export function stepGroupOf(item: PlanItem, order: StepOrder, sessionPaused: boolean): number {
  return order === 'state' ? stateRank(item, sessionPaused) : 0;
}

export function stepsInOrder(
  items: readonly PlanItem[],
  order: StepOrder,
  sessionPaused: boolean,
): readonly PlanItem[] {
  return order === 'state' ? stepsByState(items, sessionPaused) : items;
}
