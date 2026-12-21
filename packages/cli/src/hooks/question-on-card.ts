import type { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  type AskedQuestion,
  askedQuestionsOf,
  boardIsRunning,
  getSession,
  inTransaction,
  openSessionQuestion,
  type QuestionReply,
  questionReplyOf,
  recordQuestion,
  recordQuestionAnswers,
  recordToolActivity,
  SessionNotFound,
  settleSessionQuestion,
  trackerHome,
} from '@tracker/core';
import { positiveIntegerOf } from '../args.ts';
import type { Io } from '../io.ts';
import type { HookInput } from './hook-input.ts';

export const askUserQuestionTool = 'AskUserQuestion';
export const questionPollMs = 500;
export const questionWaitMs = 43_140_000;

const hangupSignals: readonly NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGHUP'];

type Answered = Extract<QuestionReply, { kind: 'answered' }>;

interface PendingQuestion {
  readonly sessionId: string;
  readonly toolUseId: string;
  readonly original: unknown;
  readonly questions: readonly AskedQuestion[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sessionHasCard(db: DatabaseSync, sessionId: string): boolean {
  try {
    return getSession(db, sessionId).cardId !== null;
  } catch (error) {
    if (error instanceof SessionNotFound) return false;
    throw error;
  }
}

function pendingQuestionOf(
  input: HookInput,
  db: DatabaseSync,
  home: string,
): PendingQuestion | null {
  if (input.toolUseId === null || !isRecord(input.toolInput)) return null;
  const original = input.toolInput['questions'];
  const questions = askedQuestionsOf(original);
  if (questions === null) return null;
  if (!sessionHasCard(db, input.sessionId) || !boardIsRunning(home)) return null;
  return { sessionId: input.sessionId, toolUseId: input.toolUseId, original, questions };
}

export function keepAnswers(input: HookInput, db: DatabaseSync): void {
  const { sessionId, toolName, toolUseId, toolInput, toolResponse } = input;
  if (toolName !== askUserQuestionTool || toolUseId === null) return;
  if (!isRecord(toolInput) || !isRecord(toolResponse) || !sessionHasCard(db, sessionId)) return;
  recordQuestionAnswers(
    db,
    { sessionId, toolUseId, questions: toolInput['questions'] },
    toolResponse['answers'],
  );
}

function waitMsOf(env: NodeJS.ProcessEnv): number {
  const raw = env['TABLINE_QUESTION_WAIT_MS'];
  return (raw === undefined ? null : positiveIntegerOf(raw)) ?? questionWaitMs;
}

async function replyWithin(
  db: DatabaseSync,
  questionId: number,
  home: string,
  waitMs: number,
  hungUp: AbortSignal,
): Promise<Answered | null> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    if (hungUp.aborted) return null;
    const reply = questionReplyOf(db, questionId);
    if (reply.kind === 'answered') return reply;
    if (reply.kind === 'released') return null;
    const left = deadline - Date.now();
    if (left <= 0 || !boardIsRunning(home)) return null;
    await sleep(Math.min(questionPollMs, left), undefined, { signal: hungUp }).catch(
      () => undefined,
    );
  }
}

function abortedOnHangup<T>(work: (hungUp: AbortSignal) => Promise<T>): Promise<T> {
  const hangup = new AbortController();
  const hangUp = (): void => {
    hangup.abort();
  };
  for (const signal of hangupSignals) process.on(signal, hangUp);
  return work(hangup.signal).finally(() => {
    for (const signal of hangupSignals) process.off(signal, hangUp);
  });
}

export async function askOnTheCard(input: HookInput, db: DatabaseSync, io: Io): Promise<void> {
  const home = trackerHome(io.env);
  const pending = pendingQuestionOf(input, db, home);
  if (pending === null) {
    recordToolActivity(db, input.sessionId, {
      endsAsking: false,
      fromSubagent: input.agentId !== null,
    });
    return;
  }
  await abortedOnHangup(async (hungUp) => {
    const questionId = inTransaction(db, () => {
      const openedId = openSessionQuestion(db, {
        sessionId: pending.sessionId,
        toolUseId: pending.toolUseId,
        questions: pending.original,
      });
      recordQuestion(db, pending.sessionId, pending.questions[0]?.question ?? null);
      return openedId;
    });
    try {
      const reply = await replyWithin(db, questionId, home, waitMsOf(io.env), hungUp);
      if (reply === null) return;
      io.out(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'allow',
            updatedInput: { questions: reply.questions, answers: reply.answers },
          },
        }),
      );
    } finally {
      settleSessionQuestion(db, questionId);
    }
  });
}
