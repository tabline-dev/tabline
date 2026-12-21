import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import type { PastQuestion, QuestionExchange } from './types.ts';

export const stepAnswerLimit = 20_000;

export interface AskedStepQuestion {
  readonly cardId: number;
  readonly itemId: number;
  readonly otherItemIds?: readonly number[];
  readonly substepId?: number;
  readonly sessionId: string;
  readonly question: string;
  readonly prompt: string;
  readonly threadId?: number;
}

export function recordStepQuestion(db: DatabaseSync, asked: AskedStepQuestion): number {
  return inTransaction(db, () => {
    const id = insertStepQuestion(db, asked);
    const addOther = db.prepare(
      'INSERT INTO step_question_other_step (question_id, plan_item_id) VALUES (?, ?)',
    );
    for (const itemId of asked.otherItemIds ?? []) addOther.run(id, itemId);
    return id;
  });
}

function insertStepQuestion(db: DatabaseSync, asked: AskedStepQuestion): number {
  const row = db
    .prepare(
      `INSERT INTO step_question (card_id, plan_item_id, session_id, question, prompt, thread_id, substep_id)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .get(
      asked.cardId,
      asked.itemId,
      asked.sessionId,
      asked.question,
      asked.prompt,
      asked.threadId ?? null,
      asked.substepId ?? null,
    );
  return column.integer(
    column.requireRow(row, () => new Error('The step question was not stored')),
    'id',
  );
}

export function forgetStepQuestion(db: DatabaseSync, id: number): void {
  db.prepare('DELETE FROM step_question WHERE id = ?').run(id);
}

export function receiveStepQuestions(db: DatabaseSync, sessionId: string, prompt: string): boolean {
  const received = db
    .prepare(
      `UPDATE step_question SET received_at = ${nowSql}
       WHERE session_id = ? AND received_at IS NULL AND answer IS NULL AND instr(?, prompt) > 0`,
    )
    .run(sessionId, prompt);
  return received.changes > 0;
}

export function answerStepQuestions(db: DatabaseSync, sessionId: string, reply: string): boolean {
  const answered = db
    .prepare(
      `UPDATE step_question SET answer = ?, answered_at = ${nowSql}
       WHERE session_id = ? AND answered_at IS NULL AND received_at IS NOT NULL`,
    )
    .run(reply.slice(0, stepAnswerLimit), sessionId);
  return answered.changes > 0;
}

export function abandonStepQuestions(db: DatabaseSync, sessionId: string): boolean {
  const abandoned = db
    .prepare(
      `UPDATE step_question SET answered_at = ${nowSql}
       WHERE session_id = ? AND answered_at IS NULL AND received_at IS NOT NULL`,
    )
    .run(sessionId);
  return abandoned.changes > 0;
}

function exchangeOf(row: column.Row): QuestionExchange {
  const answer = column.nullableText(row, 'answer');
  const abandoned = answer === null && column.nullableText(row, 'answered_at') !== null;
  return {
    question: column.text(row, 'question'),
    answer,
    ...(abandoned ? { abandoned: true } : {}),
  };
}

const withOtherSteps = `SELECT step_question.*,
  (SELECT group_concat(plan_item_id) FROM step_question_other_step
   WHERE question_id = step_question.id) AS other_item_ids
  FROM step_question`;

function otherItemIdsOf(row: column.Row): number[] {
  const joined = column.nullableText(row, 'other_item_ids');
  return joined === null ? [] : joined.split(',').map(Number);
}

function threadsOf(rows: readonly column.Row[]): PastQuestion[] {
  const replies = new Map<number, column.Row[]>();
  for (const row of rows) {
    const threadId = column.nullableInteger(row, 'thread_id');
    if (threadId !== null) replies.set(threadId, [...(replies.get(threadId) ?? []), row]);
  }
  return rows
    .filter((row) => column.nullableInteger(row, 'thread_id') === null)
    .map((root) => {
      const thread = [root, ...(replies.get(column.integer(root, 'id')) ?? [])];
      const latest = thread.at(-1) ?? root;
      const otherItemIds = otherItemIdsOf(root);
      const substepId = column.nullableInteger(root, 'substep_id');
      return {
        id: column.integer(root, 'id'),
        sessionId: column.text(latest, 'session_id'),
        askedBy: 'user',
        itemId: column.nullableInteger(root, 'plan_item_id'),
        ...(otherItemIds.length === 0 ? {} : { otherItemIds }),
        ...(substepId === null ? {} : { substepId }),
        askedAt: column.text(latest, 'asked_at'),
        exchanges: thread.map(exchangeOf),
      };
    });
}

export function stepQuestionsOfCard(db: DatabaseSync, cardId: number): PastQuestion[] {
  const rows = db.prepare(`${withOtherSteps} WHERE card_id = ? ORDER BY id`).all(cardId);
  return threadsOf(rows).sort(
    (left, right) => right.askedAt.localeCompare(left.askedAt) || right.id - left.id,
  );
}

export function stepQuestionThread(
  db: DatabaseSync,
  cardId: number,
  threadId: number,
): PastQuestion | undefined {
  const rows = db
    .prepare(`${withOtherSteps} WHERE card_id = ? AND (id = ? OR thread_id = ?) ORDER BY id`)
    .all(cardId, threadId, threadId);
  return threadsOf(rows).find((thread) => thread.id === threadId);
}
