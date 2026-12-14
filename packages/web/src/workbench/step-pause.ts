import type { SettableStepStatus } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';

export function isPausedByHand(item: PlanItem): boolean {
  return !item.done && (item.pausedAt ?? null) !== null;
}

export function resumedStatusOf(item: PlanItem): SettableStepStatus {
  return item.startedAt === null ? 'waiting' : 'in-progress';
}
