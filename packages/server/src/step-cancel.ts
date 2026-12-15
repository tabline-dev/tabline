import { setTimeout as waitMs } from 'node:timers/promises';
import { deletePlanItem, forgetStepStart, type PlanItem, type Session } from '@tracker/core';
import { currentSessionOfCard, listNameForSession, type StepSender } from './send-steps.ts';
import { paneRunningSession } from './session-pane.ts';
import { stepCancelledMessage } from './step-message.ts';
import { pasteIntoPane, sendKeyToPane } from './tmux.ts';

export type SessionNotice = 'told' | 'interrupted' | 'not-told' | 'none';

const interruptSettleMs = 250;

function isInProgress(step: PlanItem): boolean {
  return step.startedAt !== null && !step.done;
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
    const pasted = await pasteIntoPane(pane.tmux, pane.paneId, message);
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
  if (!isInProgress(step)) return 'none';
  const session = currentSessionOfCard(sender.db, cardId);
  if (session === undefined) return 'none';
  const notice = await sender.sends.hold(session.id, async () => {
    const current = currentSessionOfCard(sender.db, cardId);
    if (current === undefined) return 'none';
    return await tellSessionStepCancelled(sender, current, cardId, step);
  });
  if (notice === 'told' || notice === 'interrupted') forgetStepStart(sender.db, cardId, itemId);
  return notice;
}
