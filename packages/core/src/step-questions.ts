import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { nowSql } from './sql.ts';
import type { PastQuestion } from './types.ts';

export const stepAnswerLimit = 20_000;

export interface AskedStepQuestion {
  readonly cardId: number;
  readonly itemId: number;
  readonly sessionId: string;
  readonly question: string;
  readonly prompt: string;
  readonly received: boolean;
}

export function recordStepQuestion(db: DatabaseSync, asked: AskedStepQuestion): number {
  const row = db
    .prepare(
      `INSERT INTO step_question (card_id, plan_item_id, session_id, question, prompt, received_at)
       VALUES (?, ?, ?, ?, ?, CASE WHEN ? THEN ${nowSql} END) RETURNING id`,
    )
    .get(
      asked.cardId,
      asked.itemId,
      asked.sessionId,
      asked.question,
      asked.prompt,
      asked.received ? 1 : 0,
    );
  return column.integer(
    column.requireRow(row, () => new Error('The step question was not stored')),
    'id',
  );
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
       WHERE session_id = ? AND answer IS NULL AND received_at IS NOT NULL`,
    )
    .run(reply.slice(0, stepAnswerLimit), sessionId);
  return answered.changes > 0;
}

function toPastQuestion(row: column.Row): PastQuestion {
  return {
    id: column.integer(row, 'id'),
    sessionId: column.text(row, 'session_id'),
    askedBy: 'user',
    itemId: column.nullableInteger(row, 'plan_item_id'),
    askedAt: column.text(row, 'asked_at'),
    exchanges: [
      { question: column.text(row, 'question'), answer: column.nullableText(row, 'answer') },
    ],
  };
}

export function stepQuestionsOfCard(db: DatabaseSync, cardId: number): PastQuestion[] {
  return db
    .prepare('SELECT * FROM step_question WHERE card_id = ? ORDER BY id DESC')
    .all(cardId)
    .map(toPastQuestion);
}
