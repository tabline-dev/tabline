import type { DatabaseSync } from 'node:sqlite';
import {
  addPlanItem,
  createCard,
  databasePath,
  ensureProject,
  markStepsSent,
  openDatabase,
  type PlanItem,
  recordSession,
  resumeStep,
  type Session,
  type SessionState,
  schemaVersion,
  setSessionState,
  setStepStatus,
  stepsAwaitingSend,
  updateCard,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { type AutoSender, createAutoSender } from '../src/auto-send.ts';
import { createKeyedLock } from '../src/keyed-lock.ts';
import type { Delivery } from '../src/send-steps.ts';
import { tempFolder } from './temp-folder.ts';
import { waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const batchMs = 80;

interface Delivered {
  readonly sessionId: string;
  readonly steps: readonly string[];
}

function setup(options: { readonly state?: SessionState; readonly autoSend?: boolean } = {}) {
  const db: DatabaseSync = openDatabase(databasePath(tempFolder('tabline-auto-send-')));
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Existing'],
  });
  recordSession(db, {
    id: sessionId,
    projectId: card.projectId,
    tmuxTarget: 'tabline-0a1b2c3d',
    tmuxSocket: '/tmp/tabline-test.sock',
    tmuxServerPid: null,
    cardIdHint: card.id,
  });
  setSessionState(db, sessionId, options.state ?? 'done');
  updateCard(db, card.id, { autoSend: options.autoSend ?? true });
  const delivered: Delivered[] = [];
  let outcome: Delivery = 'sent';
  let attempts = 0;
  const failures: unknown[] = [];
  const refusals: string[] = [];
  const sends = createKeyedLock();
  const sender: AutoSender = createAutoSender(db, {
    batchMs,
    sends,
    deliver: (session: Session, _cardId: number, steps: readonly PlanItem[]) => {
      attempts += 1;
      if (outcome === 'sent' || outcome === 'pasted-without-enter') {
        delivered.push({ sessionId: session.id, steps: steps.map((s) => s.text) });
      }
      return Promise.resolve(outcome);
    },
    logRefusal: (line) => {
      refusals.push(line);
    },
    logFailure: (error) => {
      failures.push(error);
    },
  });
  onTestFinished(() => {
    sender.stop();
    db.close();
    expect(failures).toEqual([]);
  });
  return {
    db,
    cardId: card.id,
    sender,
    delivered,
    sends,
    refusals,
    attempts: () => attempts,
    setOutcome: (value: Delivery) => {
      outcome = value;
    },
    add: (text: string, addedBy?: string) => {
      addPlanItem(db, card.id, text, addedBy);
      sender.notice();
    },
  };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('sending new steps automatically', () => {
  it('sends the steps the user adds within the batch window as one message', async () => {
    const { add, delivered } = setup();
    add('Patch');
    await pause(batchMs / 4);
    add('Ship');
    await waitFor(() => delivered.length > 0);
    await pause(batchMs * 2);
    expect(delivered).toEqual([{ sessionId, steps: ['Patch', 'Ship'] }]);
  });

  it('sends a step added after a batch went out in a message of its own', async () => {
    const { add, delivered } = setup();
    add('Patch');
    await waitFor(() => delivered.length === 1);
    add('Ship');
    await waitFor(() => delivered.length === 2);
    expect(delivered.map((message) => message.steps)).toEqual([['Patch'], ['Ship']]);
  });

  it('sends to an idle session too', async () => {
    const { add, delivered } = setup({ state: 'idle' });
    add('Patch');
    await waitFor(() => delivered.length === 1);
  });

  it.each(['working', 'asking'] as const)(
    'holds the steps while the session is %s and sends them once its turn is done',
    async (state) => {
      const { add, delivered, db, sender } = setup({ state });
      add('Patch');
      await pause(batchMs * 3);
      expect(delivered).toEqual([]);
      setSessionState(db, sessionId, 'done');
      sender.notice();
      await waitFor(() => delivered.length === 1);
      expect(delivered[0]?.steps).toEqual(['Patch']);
    },
  );

  it('holds the steps while the session works and sends them once it is idle', async () => {
    const { add, delivered, db, sender } = setup({ state: 'working' });
    add('Patch');
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
    setSessionState(db, sessionId, 'idle');
    sender.notice();
    await waitFor(() => delivered.length === 1);
    expect(delivered[0]?.steps).toEqual(['Patch']);
  });

  it('holds back a step the user paused and sends it once it is resumed', async () => {
    const { add, delivered, db, cardId, sender } = setup({ state: 'working' });
    add('Patch');
    const patch = stepsAwaitingSend(db, cardId)[0];
    if (patch === undefined) throw new Error('Patch is not awaiting send');
    setStepStatus(db, cardId, patch.id, 'paused', 'user');
    setSessionState(db, sessionId, 'done');
    sender.notice();
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
    resumeStep(db, cardId, patch.id);
    sender.notice();
    await waitFor(() => delivered.length === 1);
    expect(delivered[0]?.steps).toEqual(['Patch']);
  });

  it('does not send a step the user marked in progress by hand', async () => {
    const { add, delivered, db, cardId, sender } = setup({ state: 'working' });
    add('Patch');
    const patch = stepsAwaitingSend(db, cardId)[0];
    if (patch === undefined) throw new Error('Patch is not awaiting send');
    setStepStatus(db, cardId, patch.id, 'in-progress', 'user');
    setSessionState(db, sessionId, 'done');
    sender.notice();
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
  });

  it('sends nothing while a newer tabline owns the database', async () => {
    const { add, delivered, db } = setup();
    db.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    add('Patch');
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
  });

  it('sends nothing for a card that does not send new steps', async () => {
    const { add, delivered } = setup({ autoSend: false });
    add('Patch');
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
  });

  it("sends nothing the card's own session added", async () => {
    const { add, delivered } = setup();
    add('Own idea', sessionId);
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
  });

  it('keeps the steps when the session cannot be reached and sends them on a later change', async () => {
    const { add, delivered, setOutcome, sender } = setup();
    setOutcome('no-pane');
    add('Patch');
    await pause(batchMs * 3);
    setOutcome('sent');
    sender.notice();
    await waitFor(() => delivered.length === 1);
    expect(delivered[0]?.steps).toEqual(['Patch']);
  });

  it('backs off from a card it could not send to instead of trying on every change', async () => {
    const { add, sender, setOutcome, attempts, refusals } = setup();
    setOutcome('other-program');
    add('Patch');
    const until = Date.now() + batchMs * 6;
    while (Date.now() < until) {
      sender.notice();
      await pause(10);
    }
    expect(attempts()).toBeGreaterThanOrEqual(1);
    expect(attempts()).toBeLessThanOrEqual(3);
    expect(refusals).toHaveLength(attempts());
  });

  it('logs one line naming the card and the reason for each refused send', async () => {
    const { add, cardId, setOutcome, refusals } = setup();
    setOutcome('other-program');
    add('Patch');
    await waitFor(() => refusals.length === 1);
    expect(refusals[0]).toBe(
      `could not send new steps of card #${String(cardId)}: the session pane runs another program`,
    );
  });

  it('does not paste steps again when Enter could not be pressed after the paste', async () => {
    const { add, db, cardId, sender, delivered, setOutcome } = setup();
    setOutcome('pasted-without-enter');
    add('Patch');
    await waitFor(() => delivered.length === 1);
    for (let index = 0; index < 5; index += 1) {
      sender.notice();
      await pause(batchMs);
    }
    expect(delivered).toHaveLength(1);
    expect(stepsAwaitingSend(db, cardId)).toEqual([]);
  });

  it('waits for a send already under way to the session and skips the steps it sent', async () => {
    const { add, db, cardId, sends, delivered } = setup();
    const { promise: manualSendMayFinish, resolve: finishManualSend } =
      Promise.withResolvers<undefined>();
    const manualSend = sends.hold(sessionId, async () => {
      await manualSendMayFinish;
      markStepsSent(
        db,
        cardId,
        stepsAwaitingSend(db, cardId).map((step) => step.id),
      );
    });
    add('Patch');
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
    finishManualSend(undefined);
    await manualSend;
    await pause(batchMs * 2);
    expect(delivered).toEqual([]);
  });

  it('logs a session without a pane once for the same steps and again when new steps arrive', async () => {
    const { add, sender, setOutcome, attempts, refusals } = setup();
    setOutcome('no-pane');
    add('Patch');
    const until = Date.now() + batchMs * 8;
    while (Date.now() < until) {
      sender.notice();
      await pause(10);
    }
    expect(attempts()).toBeGreaterThanOrEqual(2);
    expect(refusals).toHaveLength(1);
    add('Ship');
    await waitFor(() => refusals.length === 2);
  });
});
