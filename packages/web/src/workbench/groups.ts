import { agentsAwaitedBy, type Card, type CardSummary, type Session } from '@tracker/core/types';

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

export function groupOfSession(
  session: Pick<Session, 'state' | 'runningAgents'> | null,
): GroupName | null {
  if (session === null) return null;
  if (agentsAwaitedBy(session) > 0) return 'working';
  const { state } = session;
  if (state === 'asking') return 'needs-you';
  if (state === 'working') return 'working';
  if (state === 'paused') return 'paused';
  if (state === 'done') return 'ready';
  return null;
}

export function cardGroupOf(card: Card, latestSession: Session | null): GroupName {
  if (card.status === 'done') return 'done';
  const sessionGroup = groupOfSession(latestSession);
  if (sessionGroup !== null) return sessionGroup;
  if (card.status === 'in_progress') return 'idle';
  return 'backlog';
}

export function groupOf(summary: CardSummary): GroupName {
  return cardGroupOf(summary.card, summary.latestSession);
}

export function agentsOf(summary: CardSummary): number {
  const { card, latestSession } = summary;
  return card.status === 'done' || latestSession === null ? 0 : agentsAwaitedBy(latestSession);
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
