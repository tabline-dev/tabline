import type { StepQueueMark } from '@tracker/core/step-status';
import type { PlanItem } from '@tracker/core/types';
import { createStoredSetting } from './stored-setting.ts';

export interface ListCounts {
  readonly inProgress: number;
  readonly queued: number;
  readonly doneUnseen: number;
}

export type ListsSeen = Readonly<Record<string, string>>;

const rememberedLists = 500;

function parseListsSeen(raw: string | null): ListsSeen {
  if (raw === null) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}

export const listsSeenSetting = createStoredSetting('tracker.listsSeen', parseListsSeen, (seen) =>
  JSON.stringify(seen),
);

function lastDoneAt(steps: readonly PlanItem[]): string {
  return steps.reduce((latest, { doneAt }) => {
    return doneAt !== null && doneAt > latest ? doneAt : latest;
  }, '');
}

export function listsSeenAfter(
  seen: ListsSeen,
  listIds: readonly number[],
  shownListIds: readonly number[],
  steps: readonly PlanItem[],
): ListsSeen {
  const changes = listIds.flatMap((listId) => {
    const known = seen[String(listId)];
    if (known !== undefined && !shownListIds.includes(listId)) return [];
    const last = lastDoneAt(steps.filter((step) => step.listId === listId));
    return known !== undefined && known >= last ? [] : [[String(listId), last] as const];
  });
  if (changes.length === 0) return seen;
  const changedIds = new Set(changes.map(([listId]) => listId));
  const kept = Object.entries(seen).filter(([listId]) => !changedIds.has(listId));
  return Object.fromEntries([...kept, ...changes].slice(-rememberedLists));
}

function isUnseen(step: PlanItem, seenAt: string | undefined, viewer: string): boolean {
  return (
    seenAt !== undefined &&
    step.done &&
    step.doneBy !== viewer &&
    step.doneAt !== null &&
    step.doneAt > seenAt
  );
}

export function listCountsOf(
  listId: number,
  items: readonly PlanItem[],
  queueMarks: ReadonlyMap<number, StepQueueMark>,
  seen: ListsSeen,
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
    doneUnseen: steps.filter((step) => isUnseen(step, seen[String(listId)], viewer)).length,
  };
}
