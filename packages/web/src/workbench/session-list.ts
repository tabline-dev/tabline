import type { SessionSummary } from '@tracker/core/types';
import { createCardForSession } from '../api/client.ts';

export function sessionTitleOf(summary: SessionSummary): string {
  if (summary.cardTitle !== null) return summary.cardTitle;
  const sessionTitle = summary.session.title?.trim() ?? '';
  if (sessionTitle !== '') return sessionTitle;
  const firstLine = summary.session.lastMessage?.split('\n', 1)[0]?.trim() ?? '';
  return firstLine === '' ? 'New session' : firstLine;
}

export function sessionsToAdd(
  sessions: readonly SessionSummary[],
  openCardIds: readonly number[],
): readonly SessionSummary[] {
  return sessions.filter(
    (summary) => summary.session.cardId === null || !openCardIds.includes(summary.session.cardId),
  );
}

export async function ensureCardOfSession(summary: SessionSummary): Promise<number> {
  const { cardId } = summary.session;
  if (cardId !== null) return cardId;
  const view = await createCardForSession(summary.session.id);
  return view.card.id;
}
