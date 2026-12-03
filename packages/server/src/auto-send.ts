import type { DatabaseSync } from 'node:sqlite';
import {
  cardsWithStepsAwaitingSend,
  markStepsSent,
  type PlanItem,
  type Session,
  type SessionState,
  stepsAwaitingSend,
} from '@tracker/core';
import { currentSessionOfCard } from './send-steps.ts';

export const autoSendBatchMs = 2000;

export type StepDelivery = (
  session: Session,
  cardId: number,
  steps: readonly PlanItem[],
) => Promise<boolean>;

export interface AutoSender {
  readonly notice: () => void;
  readonly stop: () => void;
}

const readyStates: ReadonlySet<SessionState> = new Set(['waiting_for_you', 'idle']);

export function createAutoSender(
  db: DatabaseSync,
  batchMs: number,
  deliver: StepDelivery,
  logFailure: (error: unknown) => void,
): AutoSender {
  const firstSeen = new Map<number, number>();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let running = false;
  let checkAgain = false;
  let stopped = false;

  const scheduleCheck = (cardId: number, delayMs: number) => {
    if (timers.has(cardId)) return;
    const timer = setTimeout(() => {
      timers.delete(cardId);
      notice();
    }, delayMs);
    timer.unref();
    timers.set(cardId, timer);
  };

  const sendCard = async (cardId: number) => {
    const session = currentSessionOfCard(db, cardId);
    if (session === undefined || !readyStates.has(session.state)) return;
    const steps = stepsAwaitingSend(db, cardId);
    if (steps.length === 0 || !(await deliver(session, cardId, steps)) || stopped) return;
    markStepsSent(
      db,
      cardId,
      steps.map((step) => step.id),
    );
    firstSeen.delete(cardId);
  };

  const sendDueSteps = async () => {
    const waiting = cardsWithStepsAwaitingSend(db);
    for (const cardId of firstSeen.keys()) {
      if (!waiting.includes(cardId)) firstSeen.delete(cardId);
    }
    for (const cardId of waiting) {
      if (stopped) return;
      const now = Date.now();
      const since = firstSeen.get(cardId) ?? now;
      firstSeen.set(cardId, since);
      const remainingMs = since + batchMs - now;
      if (remainingMs > 0) {
        scheduleCheck(cardId, remainingMs);
        continue;
      }
      try {
        await sendCard(cardId);
      } catch (error) {
        logFailure(error);
      }
    }
  };

  const anotherPassWanted = () => checkAgain && !stopped;
  const stillRunning = () => !stopped;

  const notice = () => {
    if (stopped) return;
    if (running) {
      checkAgain = true;
      return;
    }
    running = true;
    void (async () => {
      try {
        do {
          checkAgain = false;
          await sendDueSteps();
        } while (anotherPassWanted());
      } catch (error) {
        if (stillRunning()) logFailure(error);
      } finally {
        running = false;
      }
    })();
  };

  return {
    notice,
    stop: () => {
      stopped = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
