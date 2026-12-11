import type { Card, CardSummary, Session, SessionState } from '@tracker/core/types';

export type GroupName = 'needs-you' | 'working' | 'paused' | 'ready' | 'idle' | 'backlog' | 'done';

const groupOrder: readonly GroupName[] = [
  'needs-you',
  'working',
  'paused',
  'ready',
  'idle',
  'backlog',
  'done',
];

export const groupTitles: Readonly<Record<GroupName, string>> = {
  'needs-you': 'Needs you',
  working: 'Working',
  paused: 'Paused',
  ready: 'Ready',
  idle: 'Idle',
  backlog: 'Backlog',
  done: 'Done',
};

export interface CardGroup {
  readonly name: GroupName;
  readonly cards: readonly CardSummary[];
}

export function groupOfSessionState(state: SessionState | undefined): GroupName | null {
  if (state === 'asking') return 'needs-you';
  if (state === 'working') return 'working';
  if (state === 'paused') return 'paused';
  if (state === 'done') return 'ready';
  return null;
}

export function cardGroupOf(card: Card, latestSession: Session | null): GroupName {
  if (card.status === 'done') return 'done';
  const sessionGroup = groupOfSessionState(latestSession?.state);
  if (sessionGroup !== null) return sessionGroup;
  if (card.status === 'in_progress') return 'idle';
  return 'backlog';
}

export function groupOf(summary: CardSummary): GroupName {
  return cardGroupOf(summary.card, summary.latestSession);
}

function activityOf(summary: CardSummary): string {
  return summary.latestSession?.lastActivityAt ?? summary.card.updatedAt;
}

export function compareNewestFirst(left: CardSummary, right: CardSummary): number {
  const leftActivity = activityOf(left);
  const rightActivity = activityOf(right);
  if (leftActivity !== rightActivity) return leftActivity < rightActivity ? 1 : -1;
  return right.card.id - left.card.id;
}

export function groupCards(summaries: readonly CardSummary[]): readonly CardGroup[] {
  return groupOrder
    .map((name) => ({
      name,
      cards: summaries.filter((summary) => groupOf(summary) === name).sort(compareNewestFirst),
    }))
    .filter((group) => group.cards.length > 0);
}
