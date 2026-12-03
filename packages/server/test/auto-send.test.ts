import type { DatabaseSync } from 'node:sqlite';
import {
  addPlanItem,
  createCard,
  databasePath,
  ensureProject,
  openDatabase,
  type PlanItem,
  recordSession,
  type Session,
  type SessionState,
  setSessionState,
  updateCard,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { type AutoSender, createAutoSender } from '../src/auto-send.ts';
import { tempFolder } from './temp-folder.ts';
import { waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const batchMs = 80;

interface Delivered {
  readonly sessionId: string;
  readonly steps: readonly string[];
}

function setup(options: { readonly state?: SessionState; readonly autoSend?: boolean } = {}) {
  const db: DatabaseSync = openDatabase(databasePath(tempFolder('trk-auto-send-')));
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Existing'],
  });
  recordSession(db, {
    id: sessionId,
    projectId: card.projectId,
    tmuxTarget: 'trk-0a1b2c3d',
    tmuxSocket: '/tmp/trk-test.sock',
    tmuxServerPid: null,
    cardIdHint: card.id,
  });
  setSessionState(db, sessionId, options.state ?? 'waiting_for_you');
  updateCard(db, card.id, { autoSend: options.autoSend ?? true });
  const delivered: Delivered[] = [];
  let reachable = true;
  const failures: unknown[] = [];
  const sender: AutoSender = createAutoSender(
    db,
    batchMs,
    (session: Session, _cardId: number, steps: readonly PlanItem[]) => {
      if (reachable) delivered.push({ sessionId: session.id, steps: steps.map((s) => s.text) });
      return Promise.resolve(reachable);
    },
    (error) => {
      failures.push(error);
    },
  );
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
    setReachable: (value: boolean) => {
      reachable = value;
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

  it('holds the steps while the session works and sends them once it waits', async () => {
    const { add, delivered, db, sender } = setup({ state: 'working' });
    add('Patch');
    await pause(batchMs * 3);
    expect(delivered).toEqual([]);
    setSessionState(db, sessionId, 'waiting_for_you');
    sender.notice();
    await waitFor(() => delivered.length === 1);
    expect(delivered[0]?.steps).toEqual(['Patch']);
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
    const { add, delivered, setReachable, sender } = setup();
    setReachable(false);
    add('Patch');
    await pause(batchMs * 3);
    setReachable(true);
    sender.notice();
    await waitFor(() => delivered.length === 1);
    expect(delivered[0]?.steps).toEqual(['Patch']);
  });
});
