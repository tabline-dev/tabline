import type { DatabaseSync } from 'node:sqlite';
import {
  cardsWithStepsAwaitingSend,
  markStepsSent,
  type PlanItem,
  type Session,
  type SessionState,
  schemaIsNewer,
  stepsAwaitingSend,
} from '@tracker/core';
import type { KeyedLock } from './keyed-lock.ts';
import { currentSessionOfCard, type Delivery } from './send-steps.ts';

export const autoSendBatchMs = 2000;
export const longestRetryMs = 5 * 60_000;

export type StepDelivery = (
  session: Session,
  cardId: number,
  steps: readonly PlanItem[],
) => Promise<Delivery>;

export interface AutoSendOptions {
  readonly batchMs: number;
  readonly deliver: StepDelivery;
  readonly sends: KeyedLock;
  readonly logRefusal: (line: string) => void;
  readonly logFailure: (error: unknown) => void;
}

export interface AutoSender {
  readonly notice: () => void;
  readonly stop: () => void;
}

type CardSendOutcome = 'delivered' | 'refused' | 'not-ready';

interface Retry {
  readonly refusals: number;
  readonly at: number;
}

const readyStates: ReadonlySet<SessionState> = new Set(['done', 'idle']);

const refusalReasons = {
  'no-pane': 'the session has no live tmux pane',
  'other-program': 'the session pane runs another program',
} as const;

export function createAutoSender(db: DatabaseSync, options: AutoSendOptions): AutoSender {
  const { batchMs, deliver, sends, logRefusal, logFailure } = options;
  const firstSeen = new Map<number, number>();
  const retries = new Map<number, Retry>();
  const loggedRefusals = new Map<number, string>();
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

  const backOff = (cardId: number) => {
    const refusals = (retries.get(cardId)?.refusals ?? 0) + 1;
    const delayMs = Math.min(batchMs * 2 ** refusals, longestRetryMs);
    retries.set(cardId, { refusals, at: Date.now() + delayMs });
  };

  const sendReadySteps = async (cardId: number): Promise<CardSendOutcome> => {
    const session = currentSessionOfCard(db, cardId);
    if (session === undefined || !readyStates.has(session.state)) return 'not-ready';
    const steps = stepsAwaitingSend(db, cardId);
    if (steps.length === 0) return 'delivered';
    const delivery = await deliver(session, cardId, steps);
    const card = `card #${String(cardId)}`;
    if (typeof delivery === 'object') {
      const refusal = `could not send new steps of ${card}: the board cannot check processes (${delivery.unverifiable})`;
      if (loggedRefusals.get(cardId) !== refusal) logRefusal(refusal);
      loggedRefusals.set(cardId, refusal);
      return 'refused';
    }
    if (delivery === 'no-pane' || delivery === 'other-program') {
      const refusedSteps = `${delivery} ${steps.map((step) => String(step.id)).join(',')}`;
      if (delivery === 'other-program' || loggedRefusals.get(cardId) !== refusedSteps) {
        logRefusal(`could not send new steps of ${card}: ${refusalReasons[delivery]}`);
      }
      loggedRefusals.set(cardId, refusedSteps);
      return 'refused';
    }
    loggedRefusals.delete(cardId);
    if (delivery === 'pasted-without-enter') {
      logRefusal(`pasted new steps of ${card} but could not press Enter`);
    }
    if (stopped) return 'delivered';
    markStepsSent(
      db,
      cardId,
      steps.map((step) => step.id),
    );
    return 'delivered';
  };

  const sendCard = async (cardId: number): Promise<CardSendOutcome> => {
    const session = currentSessionOfCard(db, cardId);
    if (session === undefined) return 'not-ready';
    return await sends.hold(session.id, () => sendReadySteps(cardId));
  };

  const forgetCardsNoLongerWaiting = (waiting: readonly number[]) => {
    for (const known of [firstSeen, retries, loggedRefusals]) {
      for (const cardId of known.keys()) {
        if (!waiting.includes(cardId)) known.delete(cardId);
      }
    }
  };

  const sendDueSteps = async () => {
    if (schemaIsNewer(db)) return;
    const waiting = cardsWithStepsAwaitingSend(db);
    forgetCardsNoLongerWaiting(waiting);
    for (const cardId of waiting) {
      if (stopped) return;
      const now = Date.now();
      const since = firstSeen.get(cardId) ?? now;
      firstSeen.set(cardId, since);
      const remainingMs = Math.max(since + batchMs, retries.get(cardId)?.at ?? 0) - now;
      if (remainingMs > 0) {
        scheduleCheck(cardId, remainingMs);
        continue;
      }
      try {
        const outcome = await sendCard(cardId);
        if (outcome === 'refused') backOff(cardId);
        if (outcome === 'delivered') {
          firstSeen.delete(cardId);
          retries.delete(cardId);
        }
      } catch (error) {
        logFailure(error);
        backOff(cardId);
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
