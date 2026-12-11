import { listPlanItems, type PlanItem, PlanItemNotFound } from '@tracker/core';
import { HttpError } from './http-json.ts';
import {
  currentSessionOfCard,
  listNameForSession,
  refuseUnverifiable,
  type SentSteps,
  type StepSender,
} from './send-steps.ts';
import { paneRunningSession } from './session-pane.ts';
import { stepQuestionMessage } from './step-message.ts';
import { pasteIntoPane } from './tmux.ts';

function openStep(sender: StepSender, cardId: number, itemId: number): PlanItem {
  const step = listPlanItems(sender.db, cardId).find((item) => item.id === itemId);
  if (step === undefined) throw new PlanItemNotFound(cardId, itemId, 'id');
  if (step.done) throw new HttpError(409, `Step ${String(step.position)} is already done`);
  return step;
}

function refuseWithoutLiveSession(): never {
  throw new HttpError(409, 'Start or open the session first', 'no-live-session');
}

async function pasteQuestion(
  sender: StepSender,
  cardId: number,
  itemId: number,
  question: string,
): Promise<SentSteps> {
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
  const step = openStep(sender, cardId, itemId);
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
  await pasteIntoPane(
    pane.tmux,
    pane.paneId,
    stepQuestionMessage(cardId, step, question, listName),
  );
  return { queued: session.state === 'working' };
}

export async function askAboutStep(
  sender: StepSender,
  cardId: number,
  itemId: number,
  question: string,
): Promise<SentSteps> {
  openStep(sender, cardId, itemId);
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
  return await sender.sends.hold(session.id, () => pasteQuestion(sender, cardId, itemId, question));
}
