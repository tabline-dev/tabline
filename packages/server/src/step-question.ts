import {
  listPlanItems,
  type PlanItem,
  PlanItemNotFound,
  recordCardEvent,
  recordStepQuestion,
} from '@tracker/core';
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
import { stepQuestionMessage } from './step-message.ts';

function stepOf(sender: StepSender, cardId: number, itemId: number): PlanItem {
  const step = listPlanItems(sender.db, cardId).find((item) => item.id === itemId);
  if (step === undefined) throw new PlanItemNotFound(cardId, itemId, 'id');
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
  by: string,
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
  const prompt = stepQuestionMessage(cardId, step, question, listName);
  await sendPastDraft(pane.tmux, pane.paneId, prompt);
  const queued = session.state === 'working';
  recordStepQuestion(sender.db, {
    cardId,
    itemId,
    sessionId: session.id,
    question,
    prompt,
    received: !queued,
  });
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
): Promise<SentSteps> {
  stepOf(sender, cardId, itemId);
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
  return await sender.sends.hold(session.id, () =>
    pasteQuestion(sender, cardId, itemId, question, by),
  );
}
