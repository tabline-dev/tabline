import {
  getCardView,
  receiveStepQuestions,
  recordStepQuestion,
  stepAnswerLimit,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { createCardIn, inDatabase, sendHook, startSessionOnCardIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const prompt =
  'Question about step 1 "Patch" on card #1: Why. Answer it; do not start work on the step.';

function askedAboutPatch(received: boolean): Sandbox {
  const sandbox = createSandbox();
  const card = createCardIn(sandbox, 'Fix login', ['Patch']);
  startSessionOnCardIn(sandbox, 's1', card.id);
  inDatabase(sandbox, (db) => {
    const step = getCardView(db, card.id).items[0];
    if (step === undefined) throw new Error('The card has no step');
    recordStepQuestion(db, {
      cardId: card.id,
      itemId: step.id,
      sessionId: 's1',
      question: 'Why?',
      prompt,
    });
    if (received) receiveStepQuestions(db, 's1', prompt);
  });
  return sandbox;
}

function answerIn(sandbox: Sandbox): string | null | undefined {
  return inDatabase(sandbox, (db) => getCardView(db, 1).pastQuestions[0]?.exchanges[0]?.answer);
}

function stopSaying(sandbox: Sandbox, message: string, stopHookActive = false): void {
  const result = sendHook(sandbox, 'stop', 'stop', 's1', {
    overrides: { last_assistant_message: message, stop_hook_active: stopHookActive },
  });
  expect(result.status).toBe(0);
}

describe('the answer to a question about a step', () => {
  it('is the whole closing reply of the turn that took the question', () => {
    const sandbox = askedAboutPatch(true);
    const reply = `Because ${'the redirect loops. '.repeat(100)}`;
    stopSaying(sandbox, reply);
    expect(answerIn(sandbox)).toBe(reply);
  });

  it('is cut at its limit when the reply is longer', () => {
    const sandbox = askedAboutPatch(true);
    stopSaying(sandbox, 'a'.repeat(stepAnswerLimit + 1));
    expect(answerIn(sandbox)).toHaveLength(stepAnswerLimit);
  });

  it('is not taken from a stop that only ends a held turn', () => {
    const sandbox = askedAboutPatch(true);
    stopSaying(sandbox, 'Shared.', true);
    expect(answerIn(sandbox)).toBeNull();
  });

  it('is not taken from a later turn when the turn that took the question was interrupted', () => {
    const sandbox = askedAboutPatch(true);
    expect(sendHook(sandbox, 'interrupt', 'interrupt', 's1').status).toBe(0);
    stopSaying(sandbox, 'The tests pass.');
    expect(answerIn(sandbox)).toBeNull();
  });

  it('is not taken from a resumed session when the session ended before answering', () => {
    const sandbox = askedAboutPatch(true);
    expect(sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1').status).toBe(0);
    stopSaying(sandbox, 'Resumed and ran the tests.');
    expect(answerIn(sandbox)).toBeNull();
  });

  it('waits for the prompt that carries a queued question before taking a reply', () => {
    const sandbox = askedAboutPatch(false);
    stopSaying(sandbox, 'Finished the other request.');
    expect(answerIn(sandbox)).toBeNull();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      overrides: { prompt },
    });
    stopSaying(sandbox, 'Because the redirect loops.');
    expect(answerIn(sandbox)).toBe('Because the redirect loops.');
  });
});
