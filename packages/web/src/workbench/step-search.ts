import { type PlanItem, type PlanList, type Substep, substepNumber } from '@tracker/core/types';
import { searchWordsOf } from './file-search.ts';

export const stepSearchLimit = 100;

export interface StepSearchResult {
  readonly key: string;
  readonly list: PlanList;
  readonly step: PlanItem;
  readonly substep: Substep | null;
  readonly number: string;
  readonly text: string;
  readonly done: boolean;
  readonly numberMatched: boolean;
}

const stepNumberQuery = /^\d+(?:\.\d+)?$/;

function holdsEveryWord(text: string, words: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
}

function candidatesOf(lists: readonly PlanList[], items: readonly PlanItem[]): StepSearchResult[] {
  const ordered = lists.toSorted((one, other) => one.position - other.position);
  return ordered.flatMap((list) =>
    items
      .filter((item) => item.listId === list.id)
      .toSorted((one, other) => one.position - other.position)
      .flatMap((step) => [
        {
          key: `step:${String(step.id)}`,
          list,
          step,
          substep: null,
          number: String(step.position),
          text: step.text,
          done: step.done,
          numberMatched: false,
        },
        ...step.substeps
          .toSorted((one, other) => one.position - other.position)
          .map((substep) => ({
            key: `substep:${String(substep.id)}`,
            list,
            step,
            substep,
            number: substepNumber(step, substep),
            text: substep.text,
            done: substep.done,
            numberMatched: false,
          })),
      ]),
  );
}

export function stepsMatching(
  lists: readonly PlanList[],
  items: readonly PlanItem[],
  query: string,
  limit = stepSearchLimit,
): readonly StepSearchResult[] {
  const words = searchWordsOf(query);
  if (words.length === 0) return [];
  const trimmed = query.trim();
  const numberTyped = stepNumberQuery.test(trimmed) ? trimmed : null;
  const candidates = candidatesOf(lists, items);
  const byNumber = candidates
    .filter((candidate) => candidate.number === numberTyped)
    .map((candidate) => ({ ...candidate, numberMatched: true }));
  const byText = candidates.filter(
    (candidate) => candidate.number !== numberTyped && holdsEveryWord(candidate.text, words),
  );
  return [...byNumber, ...byText].slice(0, limit);
}
