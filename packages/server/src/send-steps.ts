import type { DatabaseSync } from 'node:sqlite';
import {
  getCard,
  getPlanList,
  listPlanItems,
  listPlanLists,
  markStepsSent,
  type PlanItem,
  PlanItemNotFound,
  type Session,
  sessionsOfCard,
  workingListIdOf,
} from '@tracker/core';
import type { ProcessTable } from './claude-process.ts';
import { HttpError } from './http-json.ts';
import type { KeyedLock } from './keyed-lock.ts';
import { paneRunningSession } from './session-pane.ts';
import { planRefreshMessage, type StepsChoice, stepsMessage } from './step-message.ts';
import { pasteIntoPane } from './tmux.ts';

export interface SentSteps {
  readonly queued: boolean;
}

export function listNameForSession(
  db: DatabaseSync,
  cardId: number,
  step: PlanItem,
): string | null {
  if (listPlanLists(db, cardId).length === 1) return null;
  return getPlanList(db, cardId, step.listId).name;
}

export function currentSessionOfCard(db: DatabaseSync, cardId: number): Session | undefined {
  return sessionsOfCard(db, cardId).find((session) => session.state !== 'ended');
}

export type Delivery =
  | 'sent'
  | 'pasted-without-enter'
  | 'no-pane'
  | 'other-program'
  | { readonly unverifiable: string };

export interface StepSender {
  readonly db: DatabaseSync;
  readonly env: NodeJS.ProcessEnv;
  readonly processes: ProcessTable;
  readonly sends: KeyedLock;
}

export function refuseUnverifiable(reason: string): never {
  throw new HttpError(
    409,
    `The board cannot check which program runs in the session pane (${reason}), so it left it alone`,
    'process-checks-unavailable',
  );
}

export async function deliverMessage(
  sender: StepSender,
  session: Session,
  message: string,
): Promise<Delivery> {
  const pane = await paneRunningSession(sender.db, sender.env, sender.processes, session);
  if (pane.kind === 'unverifiable') return { unverifiable: pane.reason };
  if (pane.kind !== 'session-pane') return pane.kind;
  const pasted = await pasteIntoPane(pane.tmux, pane.paneId, message);
  return pasted === 'submitted' ? 'sent' : 'pasted-without-enter';
}

export async function deliverSteps(
  sender: StepSender,
  session: Session,
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
): Promise<Delivery> {
  const [first] = steps;
  const listName = first === undefined ? null : listNameForSession(sender.db, cardId, first);
  return await deliverMessage(sender, session, stepsMessage(cardId, steps, choice, listName));
}

function refuseUndelivered(
  session: Session | undefined,
  delivery: Delivery,
): asserts session is Session {
  if (typeof delivery === 'object') refuseUnverifiable(delivery.unverifiable);
  if (delivery === 'other-program') {
    throw new HttpError(
      409,
      'The session pane runs another program, so nothing was sent',
      'pane-not-session',
    );
  }
  if (session === undefined || delivery === 'no-pane') {
    throw new HttpError(409, 'Start or open the session first', 'no-live-session');
  }
}

function chosenSteps(
  db: DatabaseSync,
  cardId: number,
  itemIds: readonly number[],
  listId: number | undefined,
): PlanItem[] {
  const items = listPlanItems(db, cardId);
  for (const itemId of itemIds) {
    const item = items.find((candidate) => candidate.id === itemId);
    if (item === undefined) throw new PlanItemNotFound(cardId, itemId, 'id');
    if (item.done) throw new HttpError(409, `Step ${String(item.position)} is already done`);
  }
  if (itemIds.length === 0) {
    const openListId =
      listId === undefined ? workingListIdOf(db, cardId) : getPlanList(db, cardId, listId).id;
    return items.filter(
      (item) => !item.done && item.pausedAt === null && item.listId === openListId,
    );
  }
  const chosen = items.filter((item) => itemIds.includes(item.id));
  if (new Set(chosen.map((item) => item.listId)).size > 1) {
    throw new HttpError(400, 'Chosen steps must come from one plan list');
  }
  return chosen;
}

async function sendChosenSteps(
  sender: StepSender,
  session: Session | undefined,
  cardId: number,
  itemIds: readonly number[],
  listId: number | undefined,
  by: string,
): Promise<SentSteps> {
  const steps = chosenSteps(sender.db, cardId, itemIds, listId);
  if (steps.length === 0) throw new HttpError(409, 'The card has no open steps to send');
  const choice: StepsChoice = itemIds.length === 0 ? 'open-steps' : 'chosen-steps';
  const delivery =
    session === undefined ? 'no-pane' : await deliverSteps(sender, session, cardId, steps, choice);
  refuseUndelivered(session, delivery);
  markStepsSent(
    sender.db,
    cardId,
    steps.map((step) => step.id),
    by,
  );
  return { queued: session.state === 'working' };
}

export async function sendStepsToSession(
  sender: StepSender,
  cardId: number,
  itemIds: readonly number[],
  listId: number | undefined,
  by: string,
): Promise<SentSteps> {
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined)
    return await sendChosenSteps(sender, session, cardId, itemIds, listId, by);
  return await sender.sends.hold(session.id, () =>
    sendChosenSteps(sender, currentSessionOfCard(sender.db, cardId), cardId, itemIds, listId, by),
  );
}

async function sendPlanRefresh(sender: StepSender, cardId: number): Promise<SentSteps> {
  const session = currentSessionOfCard(sender.db, cardId);
  const delivery =
    session === undefined
      ? 'no-pane'
      : await deliverMessage(sender, session, planRefreshMessage(cardId));
  refuseUndelivered(session, delivery);
  return { queued: session.state === 'working' };
}

export async function askSessionToRefreshPlan(
  sender: StepSender,
  cardId: number,
): Promise<SentSteps> {
  getCard(sender.db, cardId);
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) return await sendPlanRefresh(sender, cardId);
  return await sender.sends.hold(session.id, () => sendPlanRefresh(sender, cardId));
}
