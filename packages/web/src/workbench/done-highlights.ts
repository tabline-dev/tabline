import type { PlanItem } from '@tracker/core/types';

export const doneHighlightHoldMs = 15_000;
export const doneHighlightFadeMs = 1_000;
export const doneHighlightWaitMs = 30 * 60_000;

type StepDoneFacts = Pick<PlanItem, 'id' | 'done' | 'doneAt'>;

function earliestKnown(now: number, doneAt: number): number {
  return Number.isNaN(doneAt) ? now : Math.min(now, doneAt);
}

export class DoneHighlights {
  readonly #openedAt: number;
  readonly #seenOpen = new Set<number>();
  readonly #doneSince = new Map<number, number>();
  readonly #played = new Set<number>();

  constructor(openedAt: number) {
    this.#openedAt = openedAt;
  }

  observe(steps: readonly StepDoneFacts[], now: number): void {
    for (const step of steps) {
      if (!step.done) {
        this.#seenOpen.add(step.id);
        this.#doneSince.delete(step.id);
        continue;
      }
      if (this.#doneSince.has(step.id)) continue;
      const doneAt = step.doneAt === null ? Number.NaN : Date.parse(step.doneAt);
      if (this.#seenOpen.has(step.id)) this.#doneSince.set(step.id, earliestKnown(now, doneAt));
      else if (doneAt >= this.#openedAt) this.#doneSince.set(step.id, doneAt);
    }
  }

  waits(stepId: number, now: number): boolean {
    const since = this.#doneSince.get(stepId);
    return !this.#played.has(stepId) && since !== undefined && now - since <= doneHighlightWaitMs;
  }

  markPlayed(stepId: number): void {
    this.#played.add(stepId);
  }
}

export const doneHighlights = new DoneHighlights(Date.now());
