import type { StepQueueMark } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';

export interface ListCounts {
  readonly inProgress: number;
  readonly queued: number;
  readonly doneUnseen: number;
}

export function listCountsOf(
  listId: number,
  items: readonly PlanItem[],
  queueMarks: ReadonlyMap<number, StepQueueMark>,
  viewer: string,
): ListCounts {
  const steps = items.filter((step) => step.listId === listId);
  const waitsInQueue = (step: PlanItem) => {
    const kind = queueMarks.get(step.id)?.kind;
    return kind === 'queued' || kind === 'up-next';
  };
  return {
    inProgress: steps.filter(
      (step) => !step.done && step.startedAt !== null && step.pausedAt === null,
    ).length,
    queued: steps.filter(waitsInQueue).length,
    doneUnseen: steps.filter((step) => step.done && step.doneUnseen && step.doneBy !== viewer)
      .length,
  };
}
