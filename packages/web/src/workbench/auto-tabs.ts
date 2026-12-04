import type { CardSummary } from '@tracker/core/types';
import { type GroupName, groupCards, groupOf } from './groups.ts';

const followedGroups: readonly GroupName[] = ['needs-you', 'working'];

function isFollowed(group: GroupName): boolean {
  return followedGroups.includes(group);
}

function hasLiveSession(summary: CardSummary): boolean {
  const state = summary.latestSession?.state;
  return state !== undefined && state !== 'ended';
}

function startedNewSession(before: CardSummary | undefined, after: CardSummary): boolean {
  const sessionId = after.latestSession?.id;
  if (sessionId === undefined || sessionId === before?.latestSession?.id) return false;
  const group = groupOf(after);
  return isFollowed(group) || ((group === 'idle' || group === 'ready') && hasLiveSession(after));
}

function enteredFollowedGroup(before: CardSummary | undefined, after: CardSummary): boolean {
  const group = groupOf(after);
  return isFollowed(group) && (before === undefined || groupOf(before) !== group);
}

export function cardsToAutoOpen(
  previous: readonly CardSummary[] | null,
  next: readonly CardSummary[],
  isShown: (summary: CardSummary) => boolean,
  hasStoredTabs: boolean,
): readonly number[] {
  const ordered = groupCards(next.filter(isShown)).flatMap((group) => group.cards);
  if (previous === null) {
    if (hasStoredTabs) return [];
    return ordered
      .filter((summary) => isFollowed(groupOf(summary)))
      .map((summary) => summary.card.id);
  }
  const previousById = new Map(previous.map((summary) => [summary.card.id, summary]));
  return ordered
    .filter((summary) => {
      const before = previousById.get(summary.card.id);
      return startedNewSession(before, summary) || enteredFollowedGroup(before, summary);
    })
    .map((summary) => summary.card.id);
}
