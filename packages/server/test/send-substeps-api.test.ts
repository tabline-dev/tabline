import {
  addSubstep,
  cardHistory,
  getCardView,
  setPlanItemDone,
  setSubstepDone,
  stepQueueMarksOfView,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { substepsMessage } from '../src/step-message.ts';
import { tmuxAvailable } from '../src/tmux.ts';
import { boardWithSessionInTmux, type SessionInTmux } from './session-in-tmux.ts';
import { waitFor } from './tmux-harness.ts';

async function boardWithSubsteps(setup: SessionInTmux = {}) {
  const board = await boardWithSessionInTmux(setup);
  const { server, cardId, stepId } = board;
  const patch = stepId('Patch');
  const [schema, routes, screen] = ['Schema', 'Routes', 'Screen'].map(
    (text) => addSubstep(server.seed, cardId, patch, text, 'user').id,
  ) as [number, number, number];
  const path = `/api/cards/${String(cardId)}/items/${String(patch)}/substeps/send`;
  const shownPatch = () => {
    const step = getCardView(server.seed, cardId).items.find((item) => item.id === patch);
    if (step === undefined) throw new Error('No step Patch');
    return step;
  };
  return { ...board, patch, schema, routes, screen, path, shownPatch };
}

describe.skipIf(!tmuxAvailable())('POST /api/cards/:id/items/:id/substeps/send', () => {
  it('pastes one sub-step into the session and marks its step as queued', async () => {
    const board = await boardWithSubsteps({ state: 'working' });
    const { server, cardId, recorder, pasted, routes, path, patch, shownPatch } = board;
    const message = substepsMessage(
      cardId,
      shownPatch(),
      shownPatch().substeps.filter((substep) => substep.id === routes),
    );
    expect(await server.api('POST', path, { substepIds: [routes] })).toEqual({
      status: 200,
      body: { queued: true },
    });
    await waitFor(() => recorder.received() === pasted(message));
    expect(message).toContain('Work on sub-step 2.2 of tracker card');
    const view = getCardView(server.seed, cardId);
    expect(stepQueueMarksOfView(view).get(patch)).toMatchObject({ kind: 'queued' });
    expect(cardHistory(server.seed, cardId)[0]).toMatchObject({
      action: 'sent',
      subject: 'substep',
      place: '2.2',
    });
  });

  it('pastes every open sub-step when none is named', async () => {
    const { server, cardId, recorder, schema, path } = await boardWithSubsteps();
    setSubstepDone(server.seed, cardId, schema, true, 'user');
    expect((await server.api('POST', path, {})).status).toBe(200);
    await waitFor(() => recorder.received().includes('2.2. Routes\r2.3. Screen\r'));
    expect(recorder.received()).not.toContain('Schema');
  });

  it('refuses done sub-steps, sub-steps of another step and a done step', async () => {
    const { server, cardId, stepId, schema, routes, path, recorder } = await boardWithSubsteps();
    const elsewhere = addSubstep(server.seed, cardId, stepId('Ship'), 'Tag', 'user').id;
    setSubstepDone(server.seed, cardId, schema, true, 'user');
    expect((await server.api('POST', path, { substepIds: [schema] })).status).toBe(409);
    expect((await server.api('POST', path, { substepIds: [elsewhere] })).status).toBe(404);
    setPlanItemDone(server.seed, cardId, 2, true, 'user');
    expect((await server.api('POST', path, { substepIds: [routes] })).status).toBe(409);
    expect(recorder.received()).toBe('');
  });

  it('refuses a step whose sub-steps are all done', async () => {
    const { server, cardId, schema, routes, screen, path } = await boardWithSubsteps();
    for (const id of [schema, routes, screen]) {
      setSubstepDone(server.seed, cardId, id, true, 'user');
    }
    expect((await server.api('POST', path, {})).status).toBe(409);
  });
});
