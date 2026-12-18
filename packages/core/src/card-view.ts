import type { DatabaseSync } from 'node:sqlite';
import { deviceNamesOnCard } from './card-history.ts';
import { getCard, toCard } from './cards.ts';
import * as column from './columns.ts';
import { listNotes } from './notes.ts';
import { listPlanItems } from './plan.ts';
import { listPlanLists } from './plan-lists.ts';
import { getProject } from './projects.ts';
import { openQuestionOfCard, pastQuestionsOfCard } from './session-questions.ts';
import { getSession, sessionsOfCard } from './sessions.ts';
import { spaceMembershipSql } from './spaces.ts';
import { stepQuestionsOfCard } from './step-questions.ts';
import {
  type SeesSession,
  type StepFacts,
  seenSessionFactsOf,
  stepStatusOf,
} from './step-status.ts';
import type {
  CardSummary,
  CardView,
  DoneStep,
  NotePreview,
  OpenStep,
  PastQuestion,
} from './types.ts';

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

function questionsOfBothSides(db: DatabaseSync, cardId: number): PastQuestion[] {
  return [...stepQuestionsOfCard(db, cardId), ...pastQuestionsOfCard(db, cardId)].sort(
    (first, second) => second.askedAt.localeCompare(first.askedAt),
  );
}

export function getCardView(db: DatabaseSync, cardId: number): CardView {
  const card = getCard(db, cardId);
  const deviceNames = deviceNamesOnCard(db, cardId);
  return {
    card,
    project: getProject(db, card.projectId),
    lists: listPlanLists(db, cardId),
    items: listPlanItems(db, cardId),
    notes: listNotes(db, cardId),
    sessions: sessionsOfCard(db, cardId),
    question: openQuestionOfCard(db, cardId),
    pastQuestions: questionsOfBothSides(db, cardId),
    ...(Object.keys(deviceNames).length === 0 ? {} : { deviceNames }),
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
const summaryStepLimit = 3;

function stepsByCard<Step>(rows: readonly column.Row[], stepOf: (row: column.Row) => Step) {
  const steps = new Map<number, Step[]>();
  for (const row of rows) {
    const cardId = column.integer(row, 'card_id');
    steps.set(cardId, [...(steps.get(cardId) ?? []), stepOf(row)]);
  }
  return steps;
}

function doneStepOf(row: column.Row): DoneStep {
  return {
    id: column.integer(row, 'id'),
    text: column.text(row, 'text'),
    doneAt: column.text(row, 'done_at'),
  };
}

function recentDoneStepsByCard(db: DatabaseSync): Map<number, DoneStep[]> {
  const rows = db
    .prepare(
      `SELECT card_id, id, text, done_at FROM plan_item
       WHERE done = 1 AND deleted_at IS NULL
         AND done_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
       ORDER BY card_id, position`,
    )
    .all(`-${String(recentDoneDays)} days`);
  return stepsByCard(rows, doneStepOf);
}

function latestDoneStepsByCard(db: DatabaseSync): Map<number, DoneStep[]> {
  const rows = db
    .prepare(
      `SELECT card_id, id, text, done_at FROM (
         SELECT card_id, id, text, done_at,
                row_number() OVER (PARTITION BY card_id ORDER BY done_at DESC, id DESC) AS rank
         FROM plan_item
         WHERE done = 1 AND deleted_at IS NULL AND done_at IS NOT NULL)
       WHERE rank <= ?
       ORDER BY card_id, rank`,
    )
    .all(summaryStepLimit);
  return stepsByCard(rows, doneStepOf);
}

interface NextStep {
  readonly id: number;
  readonly text: string;
  readonly facts: StepFacts;
}

function nextStepsByCard(db: DatabaseSync): Map<number, NextStep[]> {
  const rows = db
    .prepare(
      `SELECT card_id, id, text, started_at, paused_at FROM (
         SELECT plan_item.card_id, plan_item.id, plan_item.text, plan_item.started_at, plan_item.paused_at,
                row_number() OVER (PARTITION BY plan_item.card_id
                  ORDER BY plan_item.paused_at IS NOT NULL, plan_item.started_at IS NULL,
                    plan_item.position) AS rank
         FROM plan_item JOIN card ON card.id = plan_item.card_id
         WHERE plan_item.done = 0 AND plan_item.deleted_at IS NULL
           AND plan_item.list_id = card.working_list_id)
       WHERE rank <= ?
       ORDER BY card_id, rank`,
    )
    .all(summaryStepLimit);
  return stepsByCard(rows, (row) => ({
    id: column.integer(row, 'id'),
    text: column.text(row, 'text'),
    facts: {
      done: false,
      startedAt: column.nullableText(row, 'started_at'),
      pausedAt: column.nullableText(row, 'paused_at'),
    },
  }));
}

interface OpenStepCounts {
  readonly open: number;
  readonly paused: number;
}

function openStepCountsByCard(db: DatabaseSync): Map<number, OpenStepCounts> {
  const rows = db
    .prepare(
      `SELECT plan_item.card_id AS card_id,
              count(*) FILTER (WHERE plan_item.paused_at IS NULL) AS open_count,
              count(*) FILTER (WHERE plan_item.paused_at IS NOT NULL) AS paused_count
       FROM plan_item JOIN card ON card.id = plan_item.card_id
       WHERE plan_item.done = 0 AND plan_item.deleted_at IS NULL
         AND plan_item.list_id = card.working_list_id
       GROUP BY plan_item.card_id`,
    )
    .all();
  return new Map(
    rows.map((row) => [
      column.integer(row, 'card_id'),
      { open: column.integer(row, 'open_count'), paused: column.integer(row, 'paused_count') },
    ]),
  );
}

function openStepsOf(
  db: DatabaseSync,
  cardId: number,
  steps: readonly NextStep[],
  sees: SeesSession,
): OpenStep[] {
  if (steps.length === 0) return [];
  const session = seenSessionFactsOf(
    sessionsOfCard(db, cardId),
    openQuestionOfCard(db, cardId),
    sees,
  );
  return steps.map(({ id, text, facts }) => ({ id, text, status: stepStatusOf(facts, session) }));
}

function lastNoteByCard(db: DatabaseSync): Map<number, NotePreview> {
  const rows = db
    .prepare(
      `SELECT card_id, body, created_at FROM note
       WHERE id IN (SELECT max(id) FROM note WHERE deleted_at IS NULL GROUP BY card_id)`,
    )
    .all();
  return new Map(
    rows.map((row) => [
      column.integer(row, 'card_id'),
      { body: column.text(row, 'body'), createdAt: column.text(row, 'created_at') },
    ]),
  );
}

const seesEverySession: SeesSession = () => true;

export function listCardSummaries(
  db: DatabaseSync,
  filter: CardFilter = {},
  sees: SeesSession = seesEverySession,
): CardSummary[] {
  const rows = cardSummaryRows(db, filter);
  const recentDoneSteps = recentDoneStepsByCard(db);
  const latestDoneSteps = latestDoneStepsByCard(db);
  const nextSteps = nextStepsByCard(db);
  const stepCounts = openStepCountsByCard(db);
  const lastNotes = lastNoteByCard(db);
  return rows.map((row) => {
    const latestSessionId = column.nullableText(row, 'latest_session_id');
    const currentSessionId = column.nullableText(row, 'current_session_id');
    const card = toCard(row);
    const currentSession = currentSessionId === null ? null : getSession(db, currentSessionId);
    return {
      card,
      projectName: column.text(row, 'project_name'),
      doneCount: column.integer(row, 'done_count'),
      itemCount: column.integer(row, 'item_count'),
      latestSession: latestSessionId === null ? null : getSession(db, latestSessionId),
      currentSession,
      recentDoneSteps: recentDoneSteps.get(card.id) ?? [],
      latestDoneSteps: latestDoneSteps.get(card.id) ?? [],
      nextSteps: openStepsOf(db, card.id, nextSteps.get(card.id) ?? [], sees),
      openStepCount: stepCounts.get(card.id)?.open ?? 0,
      pausedStepCount: stepCounts.get(card.id)?.paused ?? 0,
      lastNote: lastNotes.get(card.id) ?? null,
    };
  });
}
