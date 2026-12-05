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

function recentDoneStepsByCard(db: DatabaseSync): Map<number, DoneStep[]> {
  const rows = db
    .prepare(
      `SELECT card_id, id, text, done_at FROM plan_item
       WHERE done = 1 AND deleted_at IS NULL
         AND done_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
       ORDER BY card_id, position`,
    )
    .all(`-${String(recentDoneDays)} days`);
  const steps = new Map<number, DoneStep[]>();
  for (const row of rows) {
    const cardId = column.integer(row, 'card_id');
    const step = {
      id: column.integer(row, 'id'),
      text: column.text(row, 'text'),
      doneAt: column.text(row, 'done_at'),
    };
    steps.set(cardId, [...(steps.get(cardId) ?? []), step]);
  }
  return steps;
}

function nextStepByCard(db: DatabaseSync): Map<number, OpenStep> {
  const rows = db
    .prepare(
      `SELECT card_id, id, text, started_at IS NOT NULL AS started FROM plan_item
       WHERE done = 0 AND deleted_at IS NULL
       ORDER BY card_id, started_at IS NULL, position`,
    )
    .all();
  const steps = new Map<number, OpenStep>();
  for (const row of rows) {
    const cardId = column.integer(row, 'card_id');
    if (steps.has(cardId)) continue;
    steps.set(cardId, {
      id: column.integer(row, 'id'),
      text: column.text(row, 'text'),
      started: column.integer(row, 'started') === 1,
    });
  }
  return steps;
}

export function listCardSummaries(db: DatabaseSync, filter: CardFilter = {}): CardSummary[] {
  const rows = cardSummaryRows(db, filter);
  const recentDoneSteps = recentDoneStepsByCard(db);
  const nextSteps = nextStepByCard(db);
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
      recentDoneSteps: recentDoneSteps.get(card.id) ?? [],
      nextStep: nextSteps.get(card.id) ?? null,
    };
  });
}
