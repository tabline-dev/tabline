import { createCard, ensureProject } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { planRefreshMessage } from '../src/step-message.ts';
import { tmuxAvailable } from '../src/tmux.ts';
import { startTestServer } from './harness.ts';
import { boardWithSessionInTmux } from './session-in-tmux.ts';
import { tempFolder } from './temp-folder.ts';
import { waitFor } from './tmux-harness.ts';

const settleMs = 300;

function refreshPath(cardId: number): string {
  return `/api/cards/${String(cardId)}/refresh-plan`;
}

describe.skipIf(!tmuxAvailable())('POST /api/cards/:id/refresh-plan', () => {
  it('pastes the request to bring the plan up to date into the session and presses Enter', async () => {
    const { server, cardId, recorder, pasted } = await boardWithSessionInTmux();
    const response = await server.api('POST', refreshPath(cardId), {});
    expect(response).toEqual({ status: 200, body: { queued: false } });
    await waitFor(() => recorder.received() === pasted(planRefreshMessage(cardId)));
  });

  it('says the request waits in the queue of a working session', async () => {
    const { server, cardId } = await boardWithSessionInTmux({ state: 'working' });
    const response = await server.api('POST', refreshPath(cardId), {});
    expect(response).toEqual({ status: 200, body: { queued: true } });
  });

  it('refuses when the session has ended', async () => {
    const { server, cardId } = await boardWithSessionInTmux({ state: 'ended' });
    expect(await server.api('POST', refreshPath(cardId), {})).toEqual({
      status: 409,
      body: { error: 'Start or open the session first', reason: 'no-live-session' },
    });
  });

  it('refuses and pastes nothing when the pane runs another program', async () => {
    const { server, cardId, recorder } = await boardWithSessionInTmux({
      claudePidOf: () => process.pid,
    });
    expect(await server.api('POST', refreshPath(cardId), {})).toMatchObject({
      status: 409,
      body: { reason: 'pane-not-session' },
    });
    await new Promise((resolve) => setTimeout(resolve, settleMs));
    expect(recorder.received()).toBe('');
  });
});

describe('POST /api/cards/:id/refresh-plan without a session', () => {
  it('refuses when the card has no session', async () => {
    const server = await startTestServer();
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, tempFolder('tabline-refresh-')).id,
      title: 'Fix login',
      createdBy: 'user',
    });
    expect(await server.api('POST', refreshPath(card.id), {})).toEqual({
      status: 409,
      body: { error: 'Start or open the session first', reason: 'no-live-session' },
    });
  });

  it('answers 404 for a card that does not exist', async () => {
    const server = await startTestServer();
    expect((await server.api('POST', refreshPath(99), {})).status).toBe(404);
  });
});
