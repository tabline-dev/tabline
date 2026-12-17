import { setTimeout as waitMs } from 'node:timers/promises';
import {
  agentsAwaitedBy,
  deletePlanItem,
  forgetStepStart,
  type PlanItem,
  type Session,
  turnEndedAtOf,
} from '@tracker/core';
import { sendPastDraft } from './claude-prompt.ts';
import {
  currentSessionOfCard,
  deliverMessage,
  listNameForSession,
  type StepSender,
} from './send-steps.ts';
import { paneRunningSession } from './session-pane.ts';
import { sentStepRemovedMessage, stepCancelledMessage } from './step-message.ts';
import { sendKeyToPane } from './tmux.ts';

export type SessionNotice = 'told' | 'interrupted' | 'not-told' | 'none';

const interruptSettleMs = 250;

function isInProgress(step: PlanItem): boolean {
  return step.startedAt !== null && !step.done;
}

function stillExpectsStep(session: Session, step: PlanItem): boolean {
  if (step.done || step.sentAt === null || step.sentAt < session.runStartedAt) return false;
  const turnEndedAt = turnEndedAtOf([session]);
  return turnEndedAt === null || step.sentAt >= turnEndedAt || agentsAwaitedBy(session) > 0;
}

async function tellSessionSentStepRemoved(
  sender: StepSender,
  session: Session,
  cardId: number,
  step: PlanItem,
): Promise<SessionNotice> {
  if (session.state === 'paused' || session.state === 'asking') return 'not-told';
  const message = sentStepRemovedMessage(cardId, step, listNameForSession(sender.db, cardId, step));
  try {
    return (await deliverMessage(sender, session, message)) === 'sent' ? 'told' : 'not-told';
  } catch {
    return 'not-told';
  }
}

async function tellSessionStepCancelled(
  sender: StepSender,
  session: Session,
  cardId: number,
  step: PlanItem,
): Promise<SessionNotice> {
  if (session.state === 'paused') return 'not-told';
  const pane = await paneRunningSession(sender.db, sender.env, sender.processes, session);
  if (pane.kind !== 'session-pane') return 'not-told';
  const message = stepCancelledMessage(cardId, step, listNameForSession(sender.db, cardId, step));
  try {
    await sendKeyToPane(pane.tmux, pane.paneId, 'Escape');
  } catch {
    return 'not-told';
  }
  await waitMs(interruptSettleMs);
  try {
    const pasted = await sendPastDraft(pane.tmux, pane.paneId, message);
    return pasted === 'submitted' ? 'told' : 'interrupted';
  } catch {
    return 'interrupted';
  }
}

export async function deleteStepTellingSession(
  sender: StepSender,
  cardId: number,
  itemId: number,
  by: string,
): Promise<SessionNotice> {
  const step = deletePlanItem(sender.db, cardId, itemId, by);
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) return 'none';
  const notice = await sender.sends.hold(session.id, async () => {
    const current = currentSessionOfCard(sender.db, cardId);
    if (current === undefined) return 'none';
    if (isInProgress(step)) return await tellSessionStepCancelled(sender, current, cardId, step);
    if (stillExpectsStep(current, step)) {
      return await tellSessionSentStepRemoved(sender, current, cardId, step);
    }
    return 'none';
  });
  if (notice === 'told' || notice === 'interrupted') forgetStepStart(sender.db, cardId, itemId);
  return notice;
}
