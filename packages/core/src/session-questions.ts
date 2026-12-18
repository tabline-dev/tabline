import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import {
  QuestionAnswersInvalid,
  SessionQuestionClosed,
  SessionQuestionNotFound,
} from './errors.ts';
import { nowSql } from './sql.ts';
import type {
  AskedQuestion,
  PastQuestion,
  QuestionAnswers,
  QuestionOption,
  SessionQuestion,
} from './types.ts';

export const maxQuestionsPerCall = 4;

export interface QuestionAsked {
  readonly sessionId: string;
  readonly toolUseId: string;
  readonly questions: unknown;
}

export type QuestionReply =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'answered'; readonly questions: unknown; readonly answers: QuestionAnswers }
  | { readonly kind: 'released' };

const stillOpen = 'answers IS NULL AND released_at IS NULL AND settled_at IS NULL';

const cardOfSession = '(SELECT session.card_id FROM session WHERE session.id = ?)';
const stepInWork = `(
  SELECT plan_item.id FROM plan_item
  WHERE plan_item.card_id = ${cardOfSession} AND plan_item.deleted_at IS NULL
    AND plan_item.done = 0 AND plan_item.started_at IS NOT NULL AND plan_item.paused_at IS NULL
  ORDER BY plan_item.started_at DESC, plan_item.id DESC LIMIT 1)`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionOf(value: unknown): QuestionOption | null {
  if (!isRecord(value)) return null;
  const { label, description } = value;
  if (typeof label !== 'string' || label === '') return null;
  return { label, description: typeof description === 'string' ? description : '' };
}

function askedQuestionOf(value: unknown): AskedQuestion | null {
  if (!isRecord(value)) return null;
  const { question, header, multiSelect, options } = value;
  if (typeof question !== 'string' || question === '' || !Array.isArray(options)) return null;
  const parsed = options.map(optionOf);
  if (!parsed.every((option): option is QuestionOption => option !== null)) return null;
  return {
    question,
    header: typeof header === 'string' ? header : '',
    multiSelect: multiSelect === true,
    options: parsed,
  };
}

export function askedQuestionsOf(value: unknown): AskedQuestion[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxQuestionsPerCall) {
    return null;
  }
  const parsed = value.map(askedQuestionOf);
  return parsed.every((question): question is AskedQuestion => question !== null) ? parsed : null;
}

function toSessionQuestion(row: column.Row): SessionQuestion {
  const questions = askedQuestionsOf(JSON.parse(column.text(row, 'questions')));
  if (questions === null) throw new TypeError('Column questions holds no valid questions');
  return {
    id: column.integer(row, 'id'),
    sessionId: column.text(row, 'session_id'),
    toolUseId: column.text(row, 'tool_use_id'),
    questions,
    createdAt: column.text(row, 'created_at'),
  };
}

export function openSessionQuestion(db: DatabaseSync, asked: QuestionAsked): number {
  db.prepare(
    `INSERT INTO session_question (session_id, tool_use_id, questions, card_id, plan_item_id)
     VALUES (?, ?, ?, ${cardOfSession}, ${stepInWork})
     ON CONFLICT (tool_use_id) DO NOTHING`,
  ).run(
    asked.sessionId,
    asked.toolUseId,
    JSON.stringify(asked.questions),
    asked.sessionId,
    asked.sessionId,
  );
  const row = db
    .prepare('SELECT id FROM session_question WHERE tool_use_id = ?')
    .get(asked.toolUseId);
  return column.integer(
    column.requireRow(row, () => new Error(`Question of ${asked.toolUseId} was not stored`)),
    'id',
  );
}

export function openQuestionOfCard(db: DatabaseSync, cardId: number): SessionQuestion | null {
  const row = db
    .prepare(
      `SELECT * FROM session_question
       WHERE ${stillOpen} AND session_id = (
         SELECT session.id FROM session WHERE session.card_id = ? AND session.state != 'ended'
         ORDER BY session.started_at DESC, session.rowid DESC LIMIT 1)
       ORDER BY id DESC LIMIT 1`,
    )
    .get(cardId);
  return row === undefined ? null : toSessionQuestion(row);
}

function questionRow(db: DatabaseSync, sessionId: string, questionId: number): column.Row {
  const row = db
    .prepare('SELECT * FROM session_question WHERE id = ? AND session_id = ?')
    .get(questionId, sessionId);
  return column.requireRow(row, () => new SessionQuestionNotFound(sessionId, questionId));
}

function requireOpen(row: column.Row): void {
  const closed =
    row['answers'] !== null || row['released_at'] !== null || row['settled_at'] !== null;
  if (closed) throw new SessionQuestionClosed(column.integer(row, 'id'));
}

function validAnswers(
  questions: readonly AskedQuestion[],
  answers: Readonly<Record<string, string>>,
): QuestionAnswers {
  const asked = new Set(questions.map((question) => question.question));
  const unknown = Object.keys(answers).find((key) => !asked.has(key));
  if (unknown !== undefined) {
    throw new QuestionAnswersInvalid(`The session did not ask "${unknown}"`);
  }
  return Object.fromEntries(
    questions.map(({ question }) => {
      const answer = (answers[question] ?? '').trim();
      if (answer === '') throw new QuestionAnswersInvalid(`"${question}" has no answer`);
      return [question, answer];
    }),
  );
}

export function answerSessionQuestion(
  db: DatabaseSync,
  sessionId: string,
  questionId: number,
  answers: Readonly<Record<string, string>>,
): QuestionAnswers {
  const row = questionRow(db, sessionId, questionId);
  requireOpen(row);
  const stored = validAnswers(toSessionQuestion(row).questions, answers);
  const changed = db
    .prepare(`UPDATE session_question SET answers = ? WHERE id = ? AND ${stillOpen}`)
    .run(JSON.stringify(stored), questionId);
  if (changed.changes === 0) throw new SessionQuestionClosed(questionId);
  return stored;
}

export function releaseSessionQuestion(
  db: DatabaseSync,
  sessionId: string,
  questionId: number,
): void {
  requireOpen(questionRow(db, sessionId, questionId));
  const changed = db
    .prepare(`UPDATE session_question SET released_at = ${nowSql} WHERE id = ? AND ${stillOpen}`)
    .run(questionId);
  if (changed.changes === 0) throw new SessionQuestionClosed(questionId);
}

function textAnswersOf(value: Readonly<Record<string, unknown>>): QuestionAnswers {
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

function answersOf(stored: string): QuestionAnswers {
  const value: unknown = JSON.parse(stored);
  if (!isRecord(value)) throw new TypeError('Column answers holds no answers object');
  return textAnswersOf(value);
}

export function recordQuestionAnswers(
  db: DatabaseSync,
  asked: QuestionAsked,
  given: unknown,
): void {
  if (!isRecord(given) || askedQuestionsOf(asked.questions) === null) return;
  const answers = textAnswersOf(given);
  if (Object.keys(answers).length === 0) return;
  const questionId = openSessionQuestion(db, asked);
  db.prepare(
    `UPDATE session_question
     SET answers = coalesce(answers, ?), settled_at = coalesce(settled_at, ${nowSql}) WHERE id = ?`,
  ).run(JSON.stringify(answers), questionId);
}

function toPastQuestion(row: column.Row): PastQuestion {
  const { id, sessionId, questions, createdAt } = toSessionQuestion(row);
  const stored = column.nullableText(row, 'answers');
  const answers = stored === null ? {} : answersOf(stored);
  return {
    id,
    sessionId,
    askedBy: 'session',
    itemId: column.nullableInteger(row, 'plan_item_id'),
    askedAt: createdAt,
    exchanges: questions.map(({ question }) => ({ question, answer: answers[question] ?? null })),
  };
}

export function pastQuestionsOfCard(db: DatabaseSync, cardId: number): PastQuestion[] {
  return db
    .prepare(
      `SELECT * FROM session_question WHERE card_id = ? AND NOT (${stillOpen}) ORDER BY id DESC`,
    )
    .all(cardId)
    .map(toPastQuestion);
}

export function questionReplyOf(db: DatabaseSync, questionId: number): QuestionReply {
  const row = db.prepare('SELECT * FROM session_question WHERE id = ?').get(questionId);
  if (row === undefined) return { kind: 'released' };
  const answers = column.nullableText(row, 'answers');
  if (answers !== null) {
    return {
      kind: 'answered',
      questions: JSON.parse(column.text(row, 'questions')),
      answers: answersOf(answers),
    };
  }
  if (row['released_at'] !== null || row['settled_at'] !== null) return { kind: 'released' };
  return { kind: 'waiting' };
}

export function settleSessionQuestion(db: DatabaseSync, questionId: number): void {
  db.prepare(
    `UPDATE session_question SET settled_at = ${nowSql} WHERE id = ? AND settled_at IS NULL`,
  ).run(questionId);
}

export function settleQuestionOfToolUse(db: DatabaseSync, toolUseId: string): void {
  db.prepare(
    `UPDATE session_question SET settled_at = ${nowSql} WHERE tool_use_id = ? AND settled_at IS NULL`,
  ).run(toolUseId);
}

export function settleQuestionsOfSession(db: DatabaseSync, sessionId: string): boolean {
  const settled = db
    .prepare(
      `UPDATE session_question SET settled_at = ${nowSql} WHERE session_id = ? AND settled_at IS NULL`,
    )
    .run(sessionId);
  return settled.changes > 0;
}
