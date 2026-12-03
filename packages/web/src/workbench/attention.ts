import type { CardSummary, Session, SessionSummary } from '@tracker/core/types';
import { groupCards, groupOf } from './groups.ts';

export function waitingCards(summaries: readonly CardSummary[]): readonly CardSummary[] {
  return groupCards(summaries).find((group) => group.name === 'needs-you')?.cards ?? [];
}

export function pageTitle(waitingCount: number): string {
  return waitingCount === 0 ? 'tracker' : `(${String(waitingCount)}) tracker`;
}

export function newlyWaiting(
  previous: readonly CardSummary[] | null,
  next: readonly CardSummary[],
): readonly CardSummary[] {
  if (previous === null) return [];
  const previouslyWaiting = new Set(
    previous
      .filter((summary) => groupOf(summary) === 'needs-you')
      .map((summary) => summary.card.id),
  );
  return next.filter(
    (summary) => groupOf(summary) === 'needs-you' && !previouslyWaiting.has(summary.card.id),
  );
}

export function nextWaitingCardId(
  waiting: readonly CardSummary[],
  activeCardId: number | null,
): number | null {
  const activeIndex = waiting.findIndex((summary) => summary.card.id === activeCardId);
  return waiting[(activeIndex + 1) % Math.max(waiting.length, 1)]?.card.id ?? null;
}

export function waitingSessionsWithoutCard(
  sessions: readonly SessionSummary[],
): readonly SessionSummary[] {
  return sessions.filter(
    (summary) => summary.session.cardId === null && summary.session.state === 'asking',
  );
}

export function readySessionsWithoutCard(
  sessions: readonly SessionSummary[],
): readonly SessionSummary[] {
  return sessions.filter(
    (summary) => summary.session.cardId === null && summary.session.state === 'done',
  );
}

export function questionOf(session: Session): string | null {
  return session.askingMessage ?? session.lastMessage;
}

export function newlyWaitingSessionsWithoutCard(
  previous: readonly SessionSummary[] | null,
  next: readonly SessionSummary[],
): readonly SessionSummary[] {
  if (previous === null) return [];
  const previouslyWaiting = new Set(
    previous
      .filter((summary) => summary.session.state === 'asking')
      .map((summary) => summary.session.id),
  );
  return waitingSessionsWithoutCard(next).filter(
    (summary) => !previouslyWaiting.has(summary.session.id),
  );
}
