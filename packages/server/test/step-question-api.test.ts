import {
  addPlanItem,
  addPlanList,
  addSubstep,
  answerStepQuestions,
  deleteSubstep,
  getCardView,
  receiveStepQuestions,
  setPlanItemDone,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { boardWithSessionInTmux } from './session-in-tmux.ts';
import { waitFor } from './tmux-harness.ts';

const settleMs = 200;

function whyPrompt(cardId: number): string {
  return `Question about step 2 "Patch" on card #${String(cardId)}: Why. Answer it; do not start work on the step.`;
}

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
          `Question about step 2 "Patch" on card #${String(cardId)}: Which file holds the redirect. Answer it; do not start work on the step.`,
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

  it('keeps the question under its step until the session answers it', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux();
    await server.api('POST', questionPath(cardId, stepId('Patch')), { question: 'Why?' });
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    expect(asked).toMatchObject({
      askedBy: 'user',
      itemId: stepId('Patch'),
      exchanges: [{ question: 'Why?', answer: null }],
    });
    receiveStepQuestions(server.seed, asked?.sessionId ?? '', whyPrompt(cardId));
    answerStepQuestions(server.seed, asked?.sessionId ?? '', 'Because.');
    expect(getCardView(server.seed, cardId).pastQuestions[0]?.exchanges[0]?.answer).toBe(
      'Because.',
    );
  });

  it('does not take a reply as the answer before the session submits the pasted question', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux();
    await server.api('POST', questionPath(cardId, stepId('Patch')), { question: 'Why?' });
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    answerStepQuestions(server.seed, asked?.sessionId ?? '', 'Answer to an earlier question.');
    expect(getCardView(server.seed, cardId).pastQuestions[0]?.exchanges[0]?.answer).toBeNull();
  });

  it('does not take the reply to the turn in work as the answer of a queued question', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux({ state: 'working' });
    await server.api('POST', questionPath(cardId, stepId('Patch')), { question: 'Why?' });
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    answerStepQuestions(server.seed, asked?.sessionId ?? '', 'Finished the other request.');
    expect(getCardView(server.seed, cardId).pastQuestions[0]?.exchanges[0]?.answer).toBeNull();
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

  it('asks about a done step too, naming it done, without asking to redo it', async () => {
    const { server, cardId, recorder, stepId, pasted } = await boardWithSessionInTmux();
    setPlanItemDone(server.seed, cardId, 1, true, 'user');
    const response = await server.api('POST', questionPath(cardId, stepId('Reproduce')), {
      question: 'How did you check it?',
    });
    expect(response).toEqual({ status: 200, body: { queued: false } });
    await waitFor(
      () =>
        recorder.received() ===
        pasted(
          `Question about done step 1 "Reproduce" on card #${String(cardId)}: How did you check it. Answer it; do not reopen or redo the step.`,
        ),
    );
  });

  it('sends a reply in a thread with the question and answer it follows', async () => {
    const { server, cardId, recorder, stepId, pasted } = await boardWithSessionInTmux();
    await server.api('POST', questionPath(cardId, stepId('Patch')), { question: 'Why?' });
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    receiveStepQuestions(server.seed, asked?.sessionId ?? '', whyPrompt(cardId));
    answerStepQuestions(server.seed, asked?.sessionId ?? '', 'Because\nthe redirect loops.');
    const response = await server.api('POST', questionPath(cardId, stepId('Patch')), {
      question: 'Where does it loop?',
      threadId: asked?.id,
    });
    expect(response).toEqual({ status: 200, body: { queued: false } });
    await waitFor(() =>
      recorder
        .received()
        .endsWith(
          pasted(
            `Follow-up about step 2 "Patch" on card #${String(cardId)}. You were asked "Why" and answered "Because the redirect loops." Now: Where does it loop. Answer it; do not start work on the step.`,
          ),
        ),
    );
    expect(getCardView(server.seed, cardId).pastQuestions).toMatchObject([
      {
        id: asked?.id,
        exchanges: [
          { question: 'Why?', answer: 'Because\nthe redirect loops.' },
          { question: 'Where does it loop?', answer: null },
        ],
      },
    ]);
  });

  it('asks about a sub-step, and once it is deleted continues the thread about its step', async () => {
    const { server, cardId, recorder, stepId, pasted } = await boardWithSessionInTmux();
    const itemId = stepId('Patch');
    const substep = addSubstep(server.seed, cardId, itemId, 'Cookie', 'user');
    const asking = { question: 'Which flag?', substepId: substep.id };
    expect((await server.api('POST', questionPath(cardId, stepId('Ship')), asking)).status).toBe(
      404,
    );
    expect(await server.api('POST', questionPath(cardId, itemId), asking)).toEqual({
      status: 200,
      body: { queued: false },
    });
    const prompt = `Question about sub-step 2.1 "Cookie" of step 2 "Patch" on card #${String(cardId)}: Which flag. Answer it; do not start work on the sub-step.`;
    await waitFor(() => recorder.received() === pasted(prompt));
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    expect(asked).toMatchObject({ itemId, substepId: substep.id });
    receiveStepQuestions(server.seed, asked?.sessionId ?? '', prompt);
    answerStepQuestions(server.seed, asked?.sessionId ?? '', 'Secure.');
    const reply = (question: string) =>
      server.api('POST', questionPath(cardId, itemId), { question, threadId: asked?.id });
    await reply('Why that one?');
    await waitFor(() => recorder.received().includes('Follow-up about sub-step 2.1 "Cookie"'));
    deleteSubstep(server.seed, cardId, substep.id, 'user');
    await reply('And now?');
    await waitFor(() => recorder.received().includes('Follow-up about step 2 "Patch"'));
    expect(getCardView(server.seed, cardId).pastQuestions).toHaveLength(1);
  });

  it('refuses a reply to a thread of another step', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux();
    await server.api('POST', questionPath(cardId, stepId('Patch')), { question: 'Why?' });
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    const response = await server.api('POST', questionPath(cardId, stepId('Reproduce')), {
      question: 'And here?',
      threadId: asked?.id,
    });
    expect(response).toMatchObject({ status: 404 });
  });

  it('refuses an unknown step and an empty question', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux();
    const ask = (itemId: number, question: unknown) =>
      server.api('POST', questionPath(cardId, itemId), { question });
    expect((await ask(999, 'Why?')).status).toBe(404);
    expect((await ask(stepId('Patch'), '   ')).status).toBe(400);
  });
});

describe.skipIf(!tmuxAvailable())('POST /api/cards/:id/question', () => {
  it('asks one question about several steps and continues it from any of them', async () => {
    const { server, cardId, recorder, stepId, pasted } = await boardWithSessionInTmux();
    setPlanItemDone(server.seed, cardId, 1, true, 'user');
    const response = await server.api('POST', `/api/cards/${String(cardId)}/question`, {
      itemIds: [stepId('Ship'), stepId('Reproduce')],
      question: 'What links them?',
    });
    expect(response).toEqual({ status: 200, body: { queued: false } });
    const prompt = `Question about steps 1 "Reproduce" (done), 3 "Ship" on card #${String(cardId)}: What links them. Answer it; do not start, reopen or redo these steps.`;
    await waitFor(() => recorder.received() === pasted(prompt));
    const [asked] = getCardView(server.seed, cardId).pastQuestions;
    expect(asked).toMatchObject({ itemId: stepId('Reproduce'), otherItemIds: [stepId('Ship')] });
    receiveStepQuestions(server.seed, asked?.sessionId ?? '', prompt);
    answerStepQuestions(server.seed, asked?.sessionId ?? '', 'The release.');
    await server.api('POST', questionPath(cardId, stepId('Ship')), {
      question: 'Which one?',
      threadId: asked?.id,
    });
    await waitFor(() =>
      recorder
        .received()
        .endsWith(
          pasted(
            `Follow-up about steps 1 "Reproduce" (done), 3 "Ship" on card #${String(cardId)}. You were asked "What links them" and answered "The release." Now: Which one. Answer it; do not start, reopen or redo these steps.`,
          ),
        ),
    );
    expect(getCardView(server.seed, cardId).pastQuestions).toHaveLength(1);
  });

  it('refuses no steps, an unknown step and steps of two lists', async () => {
    const { server, cardId, stepId } = await boardWithSessionInTmux();
    const ask = (itemIds: readonly number[]) =>
      server.api('POST', `/api/cards/${String(cardId)}/question`, { itemIds, question: 'Why?' });
    expect((await ask([])).status).toBe(400);
    expect((await ask([stepId('Patch'), 999])).status).toBe(404);
    const bugs = addPlanList(server.seed, cardId, 'Bugs');
    const elsewhere = addPlanItem(server.seed, cardId, 'Crash', 'user', { listId: bugs.id });
    expect((await ask([stepId('Patch'), elsewhere.id])).status).toBe(400);
    expect(getCardView(server.seed, cardId).pastQuestions).toEqual([]);
  });
});
