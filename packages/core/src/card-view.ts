import type { DatabaseSync } from 'node:sqlite';
import { getCard, toCard } from './cards.ts';
import * as column from './columns.ts';
import { listNotes } from './notes.ts';
import { listPlanItems } from './plan.ts';
import { getProject } from './projects.ts';
import { openQuestionOfCard } from './session-questions.ts';
import { getSession, sessionsOfCard } from './sessions.ts';
import { spaceMembershipSql } from './spaces.ts';
import type { CardSummary, CardView, DoneStep, OpenStep } from './types.ts';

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
    question: openQuestionOfCard(db, cardId),
  };
}

export interface CardFilter {
  readonly projectId?: number;
  readonly spaceId?: number;
}

function cardSummaryRows(db: DatabaseSync, filter: CardFilter): column.Row[] {
  const conditions: string[] = [];
  const values: number[] = [];
  if (filter.projectId !== undefined) {
    conditions.push('card.project_id = ?');
    values.push(filter.projectId);
  }
  if (filter.spaceId !== undefined) {
    conditions.push(spaceMembershipSql('project.path', '?'));
    values.push(filter.spaceId);
  }
  const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`;
  return db.prepare(`${summarySql}${where} ORDER BY card.updated_at DESC, card.id`).all(...values);
}

const recentDoneDays = 8;

function recentDoneStepsOf(db: DatabaseSync, cardId: number): DoneStep[] {
  return db
    .prepare(
      `SELECT id, text, done_at FROM plan_item
       WHERE card_id = ? AND done = 1 AND deleted_at IS NULL
         AND done_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
       ORDER BY position`,
    )
    .all(cardId, `-${String(recentDoneDays)} days`)
    .map((row) => ({
      id: column.integer(row, 'id'),
      text: column.text(row, 'text'),
      doneAt: column.text(row, 'done_at'),
    }));
}

function nextStepOf(db: DatabaseSync, cardId: number): OpenStep | null {
  const row = db
    .prepare(
      `SELECT id, text FROM plan_item
       WHERE card_id = ? AND done = 0 AND deleted_at IS NULL
       ORDER BY position LIMIT 1`,
    )
    .get(cardId);
  return row === undefined
    ? null
    : { id: column.integer(row, 'id'), text: column.text(row, 'text') };
}

export function listCardSummaries(db: DatabaseSync, filter: CardFilter = {}): CardSummary[] {
  const rows = cardSummaryRows(db, filter);
  return rows.map((row) => {
    const latestSessionId = column.nullableText(row, 'latest_session_id');
    const currentSessionId = column.nullableText(row, 'current_session_id');
    const card = toCard(row);
    return {
      card,
      projectName: column.text(row, 'project_name'),
      doneCount: column.integer(row, 'done_count'),
      itemCount: column.integer(row, 'item_count'),
      latestSession: latestSessionId === null ? null : getSession(db, latestSessionId),
      currentSession: currentSessionId === null ? null : getSession(db, currentSessionId),
      recentDoneSteps: recentDoneStepsOf(db, card.id),
      nextStep: nextStepOf(db, card.id),
    };
  });
}
