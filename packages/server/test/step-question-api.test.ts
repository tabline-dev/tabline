import { setPlanItemDone } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { boardWithSessionInTmux } from './session-in-tmux.ts';
import { waitFor } from './tmux-harness.ts';

const settleMs = 200;

function questionPath(cardId: number, itemId: number): string {
  return `/api/cards/${String(cardId)}/items/${String(itemId)}/question`;
}

describe.skipIf(!tmuxAvailable())('POST /api/cards/:id/items/:itemId/question', () => {
  it('pastes the question about the step into the session and asks it not to start the step', async () => {
    const { server, cardId, recorder, stepId, pasted } = await boardWithSessionInTmux();
    const response = await server.api('POST', questionPath(cardId, stepId('Patch')), {
      question: '  Which file holds the redirect?  ',
    });
    expect(response).toEqual({ status: 200, body: { queued: false } });
    await waitFor(
      () =>
        recorder.received() ===
        pasted(
          `Question about step 2 "Patch" on card #${String(cardId)}: Which file holds the redirect?. Answer it; do not start work on the step.`,
        ),
    );
  });

  it('says a question to a working session waits in its queue', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux({ state: 'working' });
    const response = await server.api('POST', questionPath(cardId, stepId('Patch')), {
      question: 'Why?',
    });
    expect(response).toEqual({ status: 200, body: { queued: true } });
  });

  it('sends nothing when the pane runs another program', async () => {
    const { server, cardId, recorder, stepId } = await boardWithSessionInTmux({
      claudePidOf: () => 999_999,
    });
    const response = await server.api('POST', questionPath(cardId, stepId('Patch')), {
      question: 'Why?',
    });
    expect(response).toMatchObject({ status: 409, body: { reason: 'pane-not-session' } });
    await new Promise((resolve) => setTimeout(resolve, settleMs));
    expect(recorder.received()).toBe('');
  });

  it('refuses a done step, an unknown step and an empty question', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux();
    setPlanItemDone(server.seed, cardId, 1, true, 'user');
    const ask = (itemId: number, question: unknown) =>
      server.api('POST', questionPath(cardId, itemId), { question });
    expect((await ask(stepId('Reproduce'), 'Why?')).status).toBe(409);
    expect((await ask(999, 'Why?')).status).toBe(404);
    expect((await ask(stepId('Patch'), '   ')).status).toBe(400);
  });
});
