import type { DatabaseSync } from 'node:sqlite';
import { getCard, toCard } from './cards.ts';
import * as column from './columns.ts';
import { listNotes } from './notes.ts';
import { listPlanItems } from './plan.ts';
import { getProject } from './projects.ts';
import { getSession, sessionsOfCard } from './sessions.ts';
import type { CardSummary, CardView } from './types.ts';

const summarySql = `
  SELECT card.*,
         project.name AS project_name,
         (SELECT count(*) FROM plan_item WHERE plan_item.card_id = card.id AND plan_item.deleted_at IS NULL) AS item_count,
         (SELECT count(*) FROM plan_item WHERE plan_item.card_id = card.id AND plan_item.done = 1 AND plan_item.deleted_at IS NULL) AS done_count,
         (SELECT session.id FROM session WHERE session.card_id = card.id
            ORDER BY session.started_at DESC, session.rowid DESC LIMIT 1) AS latest_session_id,
         (SELECT session.id FROM session WHERE session.card_id = card.id AND session.state != 'ended'
            ORDER BY session.started_at DESC, session.rowid DESC LIMIT 1) AS current_session_id
  FROM card JOIN project ON project.id = card.project_id`;

export function getCardView(db: DatabaseSync, cardId: number): CardView {
  const card = getCard(db, cardId);
  return {
    card,
    project: getProject(db, card.projectId),
    items: listPlanItems(db, cardId),
    notes: listNotes(db, cardId),
    sessions: sessionsOfCard(db, cardId),
  };
}

export function listCardSummaries(
  db: DatabaseSync,
  filter: { readonly projectId?: number } = {},
): CardSummary[] {
  const rows =
    filter.projectId === undefined
      ? db.prepare(`${summarySql} ORDER BY card.updated_at DESC, card.id`).all()
      : db
          .prepare(`${summarySql} WHERE card.project_id = ? ORDER BY card.updated_at DESC, card.id`)
          .all(filter.projectId);
  return rows.map((row) => {
    const latestSessionId = column.nullableText(row, 'latest_session_id');
    const currentSessionId = column.nullableText(row, 'current_session_id');
    return {
      card: toCard(row),
      projectName: column.text(row, 'project_name'),
      doneCount: column.integer(row, 'done_count'),
      itemCount: column.integer(row, 'item_count'),
      latestSession: latestSessionId === null ? null : getSession(db, latestSessionId),
      currentSession: currentSessionId === null ? null : getSession(db, currentSessionId),
    };
  });
}
