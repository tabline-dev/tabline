import type { CardSummary } from '@tracker/core/types';
import { cardStatusLabels } from './card-status.ts';

export interface SwitcherEntry {
  readonly projectName: string | null;
  readonly summary: CardSummary | null;
}

function stepCountOf({ doneCount, itemCount }: CardSummary): string | null {
  if (itemCount === 0) return null;
  return `${String(doneCount)}/${String(itemCount)} ${itemCount === 1 ? 'step' : 'steps'}`;
}

export function sessionDetailsOf({ projectName, summary }: SwitcherEntry): string {
  const parts = [
    projectName,
    summary === null ? null : cardStatusLabels[summary.card.status],
    summary === null ? null : stepCountOf(summary),
  ];
  return parts.filter((part) => part !== null).join(' · ');
}
