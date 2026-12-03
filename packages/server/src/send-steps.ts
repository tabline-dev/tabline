import type { DatabaseSync } from 'node:sqlite';
import {
  listPlanItems,
  markStepsSent,
  type PlanItem,
  PlanItemNotFound,
  type Session,
  sessionsOfCard,
} from '@tracker/core';
import type { ProcessTable } from './claude-process.ts';
import { HttpError } from './http-json.ts';
import { paneRunningSession } from './session-pane.ts';
import { type StepsChoice, stepsMessage } from './step-message.ts';
import { pasteIntoPane } from './tmux.ts';

export interface SentSteps {
  readonly queued: boolean;
}

export function currentSessionOfCard(db: DatabaseSync, cardId: number): Session | undefined {
  return sessionsOfCard(db, cardId).find((session) => session.state !== 'ended');
}

export type Delivery = 'sent' | 'no-pane' | 'other-program';

export async function deliverSteps(
  env: NodeJS.ProcessEnv,
  processes: ProcessTable,
  session: Session,
  cardId: number,
  steps: readonly PlanItem[],
  choice: StepsChoice,
): Promise<Delivery> {
  const pane = await paneRunningSession(env, processes, session);
  if (pane.kind !== 'session-pane') return pane.kind;
  await pasteIntoPane(pane.tmux, pane.paneId, stepsMessage(cardId, steps, choice));
  return 'sent';
}

function chosenSteps(db: DatabaseSync, cardId: number, itemIds: readonly number[]): PlanItem[] {
  const items = listPlanItems(db, cardId);
  for (const itemId of itemIds) {
    const item = items.find((candidate) => candidate.id === itemId);
    if (item === undefined) throw new PlanItemNotFound(cardId, itemId, 'id');
    if (item.done) throw new HttpError(409, `Step ${String(item.position)} is already done`);
  }
  if (itemIds.length === 0) return items.filter((item) => !item.done);
  return items.filter((item) => itemIds.includes(item.id));
}

export async function sendStepsToSession(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  processes: ProcessTable,
  cardId: number,
  itemIds: readonly number[],
): Promise<SentSteps> {
  const steps = chosenSteps(db, cardId, itemIds);
  if (steps.length === 0) throw new HttpError(409, 'The card has no open steps to send');
  const session = currentSessionOfCard(db, cardId);
  const choice: StepsChoice = itemIds.length === 0 ? 'open-steps' : 'chosen-steps';
  const delivery =
    session === undefined
      ? 'no-pane'
      : await deliverSteps(env, processes, session, cardId, steps, choice);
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
  markStepsSent(
    db,
    cardId,
    steps.map((step) => step.id),
  );
  return { queued: session.state === 'working' };
}
