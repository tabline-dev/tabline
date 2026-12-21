import {
  forgetStepQuestion,
  listPlanItems,
  type PlanItem,
  PlanItemNotFound,
  recordCardEvent,
  recordStepQuestion,
  SubstepNotFound,
  stepQuestionThread,
  substepNumber,
} from '@tracker/core';
import type { PastQuestion, QuestionExchange } from '@tracker/core/types';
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
import {
  type AskedAbout,
  type AskedSteps,
  type AskedSubstep,
  stepFollowUpMessage,
  stepQuestionMessage,
} from './step-message.ts';

function stepsOf(sender: StepSender, cardId: number, itemIds: readonly number[]): AskedSteps {
  const items = listPlanItems(sender.db, cardId);
  const missing = itemIds.find((itemId) => !items.some((item) => item.id === itemId));
  if (missing !== undefined) throw new PlanItemNotFound(cardId, missing, 'id');
  const [first, ...others] = items.filter((item) => itemIds.includes(item.id));
  if (first === undefined) throw new HttpError(400, 'Choose the steps to ask about');
  if (others.some((step) => step.listId !== first.listId)) {
    throw new HttpError(400, 'Chosen steps must come from one plan list');
  }
  return [first, ...others];
}

function substepOf(
  sender: StepSender,
  cardId: number,
  itemId: number,
  substepId: number,
): AskedSubstep {
  const [step] = stepsOf(sender, cardId, [itemId]);
  const substep = step.substeps.find((candidate) => candidate.id === substepId);
  if (substep === undefined) {
    throw new SubstepNotFound(cardId, `with id ${String(substepId)} under this step`);
  }
  return { step, substep };
}

function subjectOfThread(
  sender: StepSender,
  cardId: number,
  itemId: number,
  thread: PastQuestion,
): AskedAbout {
  const [asked] = stepsOf(sender, cardId, [itemId]);
  const substep = asked.substeps.find((candidate) => candidate.id === thread.substepId);
  if (substep !== undefined) return { step: asked, substep };
  const about = [thread.itemId, ...(thread.otherItemIds ?? [])];
  const [first = asked, ...others] = listPlanItems(sender.db, cardId).filter(
    (item: PlanItem) => about.includes(item.id) && item.listId === asked.listId,
  );
  return [first, ...others];
}

function refuseWithoutLiveSession(): never {
  throw new HttpError(409, 'Start or open the session first', 'no-live-session');
}

interface StepThread {
  readonly id: number;
  readonly about: AskedAbout;
  readonly earlier: QuestionExchange;
}

export interface FollowedThread {
  readonly id: number;
  readonly sees: SeesSession;
}

export type SeesSession = (sessionId: string) => boolean;

function threadOf(
  sender: StepSender,
  cardId: number,
  itemId: number,
  thread: FollowedThread,
): StepThread {
  const found = stepQuestionThread(sender.db, cardId, thread.id);
  const earlier = found?.exchanges.at(-1);
  if (
    found === undefined ||
    ![found.itemId, ...(found.otherItemIds ?? [])].includes(itemId) ||
    earlier === undefined ||
    !thread.sees(found.sessionId)
  ) {
    throw new HttpError(404, 'No such question thread under this step', 'thread-not-found');
  }
  return { id: found.id, about: subjectOfThread(sender, cardId, itemId, found), earlier };
}

interface QuestionPlace {
  readonly first: PlanItem;
  readonly others: readonly PlanItem[];
  readonly subject: 'step' | 'substep';
  readonly place: string;
  readonly substepId?: number;
}

function placeOf(about: AskedAbout): QuestionPlace {
  if ('substep' in about) {
    const { step, substep } = about;
    return {
      first: step,
      others: [],
      subject: 'substep',
      place: substepNumber(step, substep),
      substepId: substep.id,
    };
  }
  const [first, ...others] = about;
  const place = about.map((step) => String(step.position)).join(', ');
  return { first, others, subject: 'step', place };
}

async function pasteQuestion(
  sender: StepSender,
  cardId: number,
  about: AskedAbout,
  question: string,
  by: string,
  thread: StepThread | null,
): Promise<SentSteps> {
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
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
  const { first, others, subject, place, substepId } = placeOf(about);
  const listName = listNameForSession(sender.db, cardId, first);
  const prompt =
    thread === null
      ? stepQuestionMessage(cardId, about, question, listName)
      : stepFollowUpMessage(cardId, about, thread.earlier, question, listName);
  const askedId = recordStepQuestion(sender.db, {
    cardId,
    itemId: first.id,
    otherItemIds: others.map((step) => step.id),
    ...(substepId === undefined ? {} : { substepId }),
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
    subject,
    text: question,
    place,
    list: listName,
  });
  return { queued };
}

async function askSession(
  sender: StepSender,
  cardId: number,
  question: string,
  by: string,
  subject: () => { readonly about: AskedAbout; readonly thread: StepThread | null },
): Promise<SentSteps> {
  subject();
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) refuseWithoutLiveSession();
  return await sender.sends.hold(session.id, () => {
    const { about, thread } = subject();
    return pasteQuestion(sender, cardId, about, question, by, thread);
  });
}

export async function askAboutSteps(
  sender: StepSender,
  cardId: number,
  itemIds: readonly number[],
  question: string,
  by: string,
): Promise<SentSteps> {
  return await askSession(sender, cardId, question, by, () => ({
    about: stepsOf(sender, cardId, itemIds),
    thread: null,
  }));
}

export async function askAboutSubstep(
  sender: StepSender,
  cardId: number,
  itemId: number,
  substepId: number,
  question: string,
  by: string,
): Promise<SentSteps> {
  return await askSession(sender, cardId, question, by, () => ({
    about: substepOf(sender, cardId, itemId, substepId),
    thread: null,
  }));
}

export async function replyInThread(
  sender: StepSender,
  cardId: number,
  itemId: number,
  followed: FollowedThread,
  question: string,
  by: string,
): Promise<SentSteps> {
  return await askSession(sender, cardId, question, by, () => {
    const thread = threadOf(sender, cardId, itemId, followed);
    return { about: thread.about, thread };
  });
}
