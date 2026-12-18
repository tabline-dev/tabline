import {
  forgetStepQuestion,
  listPlanItems,
  type PlanItem,
  PlanItemNotFound,
  recordCardEvent,
  recordStepQuestion,
  stepQuestionThread,
} from '@tracker/core';
import type { QuestionExchange } from '@tracker/core/types';
import { sendPastDraft } from './claude-prompt.ts';
import { HttpError } from './http-json.ts';
import {
  currentSessionOfCard,
  listNameForSession,
  refuseUnverifiable,
  type SentSteps,
  type StepSender,
} from './send-steps.ts';
import { paneRunningSession } from './session-pane.ts';
import { stepFollowUpMessage, stepQuestionMessage } from './step-message.ts';

function stepOf(sender: StepSender, cardId: number, itemId: number): PlanItem {
  const step = listPlanItems(sender.db, cardId).find((item) => item.id === itemId);
  if (step === undefined) throw new PlanItemNotFound(cardId, itemId, 'id');
  return step;
}

function refuseWithoutLiveSession(): never {
  throw new HttpError(409, 'Start or open the session first', 'no-live-session');
}

interface StepThread {
  readonly id: number;
  readonly earlier: QuestionExchange;
}

export type SeesSession = (sessionId: string) => boolean;

function threadOf(
  sender: StepSender,
  cardId: number,
  itemId: number,
  thread: { readonly id: number; readonly sees: SeesSession },
): StepThread {
  const found = stepQuestionThread(sender.db, cardId, thread.id);
  const earlier = found?.exchanges.at(-1);
  if (
    found === undefined ||
    found.itemId !== itemId ||
    earlier === undefined ||
    !thread.sees(found.sessionId)
  ) {
    throw new HttpError(404, 'No such question thread under this step', 'thread-not-found');
  }
  return { id: found.id, earlier };
}

async function pasteQuestion(
  sender: StepSender,
  cardId: number,
  itemId: number,
  question: string,
  by: string,
  thread: StepThread | null,
): Promise<SentSteps> {
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
  const step = stepOf(sender, cardId, itemId);
  const pane = await paneRunningSession(sender.db, sender.env, sender.processes, session);
  if (pane.kind === 'unverifiable') refuseUnverifiable(pane.reason);
  if (pane.kind === 'other-program') {
    throw new HttpError(
      409,
      'The session pane runs another program, so nothing was sent',
      'pane-not-session',
    );
  }
  if (pane.kind === 'no-pane') refuseWithoutLiveSession();
  const listName = listNameForSession(sender.db, cardId, step);
  const prompt =
    thread === null
      ? stepQuestionMessage(cardId, step, question, listName)
      : stepFollowUpMessage(cardId, step, thread.earlier, question, listName);
  const askedId = recordStepQuestion(sender.db, {
    cardId,
    itemId,
    sessionId: session.id,
    question,
    prompt,
    ...(thread === null ? {} : { threadId: thread.id }),
  });
  try {
    await sendPastDraft(pane.tmux, pane.paneId, prompt);
  } catch (error) {
    forgetStepQuestion(sender.db, askedId);
    throw error;
  }
  const queued = session.state === 'working';
  recordCardEvent(sender.db, cardId, {
    by,
    action: 'asked',
    subject: 'step',
    text: question,
    place: String(step.position),
    list: listName,
  });
  return { queued };
}

export async function askAboutStep(
  sender: StepSender,
  cardId: number,
  itemId: number,
  question: string,
  by: string,
  thread: { readonly id: number; readonly sees: SeesSession } | null = null,
): Promise<SentSteps> {
  stepOf(sender, cardId, itemId);
  if (thread !== null) threadOf(sender, cardId, itemId, thread);
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
  return await sender.sends.hold(session.id, () =>
    pasteQuestion(
      sender,
      cardId,
      itemId,
      question,
      by,
      thread === null ? null : threadOf(sender, cardId, itemId, thread),
    ),
  );
}
