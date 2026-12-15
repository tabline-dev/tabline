import {
  listPlanItems,
  markStepsSent,
  pauseSession,
  recordStop,
  setSessionState,
  startPlanItem,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { boardWithSessionInTmux, sessionId } from './session-in-tmux.ts';
import { recordingProgram, waitFor } from './tmux-harness.ts';

const escapeKey = '\u001b';

async function boardWorkingOnPatch(setup: Parameters<typeof boardWithSessionInTmux>[0] = {}) {
  const board = await boardWithSessionInTmux({ state: 'working', ...setup });
  startPlanItem(board.server.seed, board.cardId, 2);
  const stepPath = (text: string) =>
    `/api/cards/${String(board.cardId)}/items/${String(board.stepId(text))}`;
  return { ...board, stepPath };
}

const cancelMessage = (cardId: number) =>
  `The user cancelled step 2 "Patch" on card #${String(cardId)}. Stop working on it and do not redo it.`;

describe.skipIf(!tmuxAvailable())('DELETE /api/cards/:id/items/:itemId', () => {
  it('interrupts the session with Escape and tells it the step in progress was cancelled', async () => {
    const { server, cardId, recorder, stepPath, pasted } = await boardWorkingOnPatch();
    const response = await server.api('DELETE', stepPath('Patch'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'told' } });
    expect(listPlanItems(server.seed, cardId).map((item) => item.text)).toEqual([
      'Reproduce',
      'Ship',
    ]);
    await waitFor(() => recorder.received() === `${escapeKey}${pasted(cancelMessage(cardId))}`);
  });

  it('brings a cancelled step back as open without telling the session anything', async () => {
    const { server, cardId, recorder, stepId, stepPath, pasted } = await boardWorkingOnPatch();
    const patch = stepId('Patch');
    await server.api('DELETE', stepPath('Patch'));
    await waitFor(() => recorder.received() === `${escapeKey}${pasted(cancelMessage(cardId))}`);
    const restored = await server.api(
      'POST',
      `/api/cards/${String(cardId)}/items/${String(patch)}/restore`,
    );
    expect(restored.status).toBe(200);
    expect(listPlanItems(server.seed, cardId).find((item) => item.id === patch)?.startedAt).toBe(
      null,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(recorder.received()).toBe(`${escapeKey}${pasted(cancelMessage(cardId))}`);
  });

  it('still deletes the step and says the session was not told when the pane runs another program', async () => {
    const { server, cardId, recorder, stepPath } = await boardWorkingOnPatch({
      claudePidOf: () => 999_999,
    });
    const response = await server.api('DELETE', stepPath('Patch'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'not-told' } });
    expect(listPlanItems(server.seed, cardId)).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(recorder.received()).toBe('');
  });

  it('forgets the start and says the session was interrupted but not told why when the paste fails after Escape', async () => {
    const recorder = recordingProgram({ keepsShell: true, quitsAfterFirstKey: true });
    const { server, cardId, stepId, stepPath } = await boardWorkingOnPatch({ recorder });
    const patch = stepId('Patch');
    const response = await server.api('DELETE', stepPath('Patch'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'interrupted' } });
    expect(recorder.received()).toBe(escapeKey);
    await server.api('POST', `/api/cards/${String(cardId)}/items/${String(patch)}/restore`);
    expect(listPlanItems(server.seed, cardId).find((item) => item.id === patch)?.startedAt).toBe(
      null,
    );
  });

  it('sends no keys when the deleted step is not in progress', async () => {
    const { server, cardId, recorder, stepPath } = await boardWorkingOnPatch();
    const response = await server.api('DELETE', stepPath('Ship'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'none' } });
    expect(listPlanItems(server.seed, cardId)).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(recorder.received()).toBe('');
  });

  it('tells the session without interrupting it that a step sent but not started is gone', async () => {
    const { server, cardId, recorder, stepId, stepPath, pasted } = await boardWorkingOnPatch();
    const ship = stepId('Ship');
    markStepsSent(server.seed, cardId, [ship]);
    const response = await server.api('DELETE', stepPath('Ship'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'told' } });
    const message = `The user removed step 3 "Ship" from card #${String(cardId)} after sending it to you. Do not start it, and stop if you already have; carry on with the rest of your work.`;
    await waitFor(() => recorder.received() === pasted(message));
    await server.api('POST', `/api/cards/${String(cardId)}/items/${String(ship)}/restore`);
    expect(listPlanItems(server.seed, cardId).find((item) => item.id === ship)?.sentAt).toBe(null);
  });

  it('pastes nothing into an open question and says the session was not told', async () => {
    const { server, cardId, recorder, stepId, stepPath } = await boardWorkingOnPatch();
    markStepsSent(server.seed, cardId, [stepId('Ship')]);
    setSessionState(server.seed, sessionId, 'asking');
    const response = await server.api('DELETE', stepPath('Ship'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'not-told' } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(recorder.received()).toBe('');
  });

  it('does not wake a session that finished its turn after the step was sent', async () => {
    const { server, cardId, recorder, stepId, stepPath } = await boardWorkingOnPatch();
    markStepsSent(server.seed, cardId, [stepId('Ship')]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    recordStop(server.seed, sessionId, 'Done');
    const response = await server.api('DELETE', stepPath('Ship'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'none' } });
    expect(recorder.received()).toBe('');
  });

  it('leaves a paused session alone and says it was not told', async () => {
    const { server, recorder, stepPath } = await boardWorkingOnPatch();
    pauseSession(server.seed, sessionId, 'manual', null);
    const response = await server.api('DELETE', stepPath('Patch'));
    expect(response).toMatchObject({ status: 200, body: { sessionNotice: 'not-told' } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(recorder.received()).toBe('');
  });
});
