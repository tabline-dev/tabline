import type { PlanItem } from '@tracker/core/types';

export const doneHighlightHoldMs = 15_000;
export const doneHighlightFadeMs = 1_000;

export type DoneStep = Pick<PlanItem, 'id' | 'doneAt' | 'doneUnseen'>;

function doneKeyOf(step: DoneStep): string {
  return `${String(step.id)} ${step.doneAt ?? ''}`;
}

export class DoneHighlights {
  readonly #played = new Set<string>();

  waits(step: DoneStep): boolean {
    return step.doneUnseen && !this.#played.has(doneKeyOf(step));
  }

  markPlayed(step: DoneStep): void {
    this.#played.add(doneKeyOf(step));
  }
}

export const doneHighlights = new DoneHighlights();
