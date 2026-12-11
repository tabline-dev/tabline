import { describe, expect, it } from 'vitest';
import { getCardView, listCardSummaries } from '../src/card-view.ts';
import { createCard, getCard, updateCard } from '../src/cards.ts';
import { DoneStepNotPausable } from '../src/errors.ts';
import {
  addPlanItem,
  cardsWithStepsAwaitingSend,
  listPlanItems,
  resumeStep,
  setPlanItemDone,
  setStepStatus,
  startPlanItem,
  stepsAwaitingSend,
} from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import { openSessionQuestion } from '../src/session-questions.ts';
import { pauseSession, recordQuestion, recordSession, setSessionState } from '../src/sessions.ts';
import {
  type CardSessionFacts,
  cardSessionFactsOf,
  type StepFacts,
  type StepStatus,
  stepStatusesOfView,
  stepStatusOf,
} from '../src/step-status.ts';
import type { SessionState } from '../src/types.ts';
import { tempDatabase } from './temp-database.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const moment = '2026-12-11T10:00:00.000Z';

function factsOf(state: SessionState | null, openQuestion = false): CardSessionFacts {
  return { state, openQuestion };
}

const waitingStep: StepFacts = { done: false, startedAt: null, pausedAt: null };
const startedStep: StepFacts = { done: false, startedAt: moment, pausedAt: null };
const pausedStep: StepFacts = { done: false, startedAt: null, pausedAt: moment };
const pausedStartedStep: StepFacts = { done: false, startedAt: moment, pausedAt: moment };
const doneStep: StepFacts = { done: true, startedAt: null, pausedAt: null };

describe('deriving the status of a step', () => {
  const table: readonly (readonly [string, StepFacts, CardSessionFacts, StepStatus])[] = [
    ['an open step nobody took', waitingStep, factsOf('working'), 'waiting'],
    ['an open step while the session asks', waitingStep, factsOf('asking', true), 'waiting'],
    ['a started step of a working session', startedStep, factsOf('working'), 'in-progress'],
    ['a started step without a session', startedStep, factsOf(null), 'in-progress'],
    ['a started step while the session asks', startedStep, factsOf('asking'), 'needs-you'],
    ['a started step with an open question', startedStep, factsOf('idle', true), 'needs-you'],
    ['a started step of a paused session', startedStep, factsOf('paused'), 'paused'],
    ['a step paused by hand', pausedStep, factsOf('working'), 'paused'],
    ['a started step paused by hand', pausedStartedStep, factsOf('asking', true), 'paused'],
    ['a done step', doneStep, factsOf('asking', true), 'done'],
    ['a done step that was paused', { ...doneStep, pausedAt: moment }, factsOf(null), 'done'],
  ];
  it.each(table)('calls %s by its status', (_, step, session, status) => {
    expect(stepStatusOf(step, session)).toBe(status);
  });

  it('does not call a step paused when its pause is missing', () => {
    const unknownPause = { done: false, startedAt: null } as unknown as StepFacts;
    expect(stepStatusOf(unknownPause, factsOf(null))).toBe('waiting');
  });
});

function cardWithPlan() {
  const db = tempDatabase();
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Reproduce', 'Patch', 'Ship'],
  });
  return { db, card };
}

function sessionOnCard(db: ReturnType<typeof tempDatabase>, cardId: number) {
  recordSession(db, {
    id: sessionId,
    projectId: getCard(db, cardId).projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
  });
}

function statusesOf(db: ReturnType<typeof tempDatabase>, cardId: number): StepStatus[] {
  const view = getCardView(db, cardId);
  const statuses = stepStatusesOfView(view);
  return view.items.map((item) => statuses.get(item.id) ?? 'waiting');
}

function itemIdAt(db: ReturnType<typeof tempDatabase>, cardId: number, position: number): number {
  const item = listPlanItems(db, cardId).find((candidate) => candidate.position === position);
  if (item === undefined) throw new Error(`No step ${String(position)}`);
  return item.id;
}

describe('the session facts of a card', () => {
  it('reads the current session and its open question', () => {
    const { db, card } = cardWithPlan();
    expect(cardSessionFactsOf(getCardView(db, card.id))).toEqual(factsOf(null));
    sessionOnCard(db, card.id);
    setSessionState(db, sessionId, 'working');
    expect(cardSessionFactsOf(getCardView(db, card.id))).toEqual(factsOf('working'));
    openSessionQuestion(db, {
      sessionId,
      toolUseId: 'tool-1',
      questions: [{ question: 'Which?', header: '', options: [{ label: 'A' }] }],
    });
    expect(cardSessionFactsOf(getCardView(db, card.id))).toEqual(factsOf('working', true));
  });
});

describe('statuses on a card', () => {
  it('shows the started step as needing you while the session asks', () => {
    const { db, card } = cardWithPlan();
    sessionOnCard(db, card.id);
    startPlanItem(db, card.id, 2);
    expect(statusesOf(db, card.id)).toEqual(['waiting', 'in-progress', 'waiting']);
    recordQuestion(db, sessionId, 'Pick one');
    expect(statusesOf(db, card.id)).toEqual(['waiting', 'needs-you', 'waiting']);
    pauseSession(db, sessionId, 'manual', null);
    expect(statusesOf(db, card.id)).toEqual(['waiting', 'paused', 'waiting']);
  });
});

describe('setting the status of a step by hand', () => {
  it('marks a step in progress without stopping the step the session works on', () => {
    const { db, card } = cardWithPlan();
    startPlanItem(db, card.id, 1);
    setStepStatus(db, card.id, itemIdAt(db, card.id, 3), 'in-progress', 'user');
    expect(statusesOf(db, card.id)).toEqual(['in-progress', 'waiting', 'in-progress']);
  });

  it('keeps the start time of a step already in progress', () => {
    const { db, card } = cardWithPlan();
    const startedAt = startPlanItem(db, card.id, 1).startedAt;
    const item = setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'in-progress', 'user');
    expect(item.startedAt).toBe(startedAt);
  });

  it('forgets the start when a started step goes back to waiting', () => {
    const { db, card } = cardWithPlan();
    startPlanItem(db, card.id, 2);
    const item = setStepStatus(db, card.id, itemIdAt(db, card.id, 2), 'waiting', 'user');
    expect(item).toMatchObject({ startedAt: null, pausedAt: null, done: false });
  });

  it('checks a step marked done and unchecks it when it goes back to waiting', () => {
    const { db, card } = cardWithPlan();
    const itemId = itemIdAt(db, card.id, 1);
    expect(setStepStatus(db, card.id, itemId, 'done', 'user')).toMatchObject({
      done: true,
      doneBy: 'user',
    });
    expect(setStepStatus(db, card.id, itemId, 'waiting', 'user')).toMatchObject({
      done: false,
      doneAt: null,
    });
  });

  it('reopens a done step marked in progress', () => {
    const { db, card } = cardWithPlan();
    setPlanItemDone(db, card.id, 1, true, 'user');
    setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'in-progress', 'user');
    expect(statusesOf(db, card.id)[0]).toBe('in-progress');
  });

  it('refuses to pause a done step and keeps it done', () => {
    const { db, card } = cardWithPlan();
    setPlanItemDone(db, card.id, 1, true, 'user');
    expect(() => setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'paused', 'user')).toThrow(
      new DoneStepNotPausable(card.id, 1),
    );
    expect(statusesOf(db, card.id)[0]).toBe('done');
    expect(listPlanItems(db, card.id)[0]?.pausedAt).toBeNull();
  });

  it('pauses a started step and resumes it in progress', () => {
    const { db, card } = cardWithPlan();
    startPlanItem(db, card.id, 2);
    const itemId = itemIdAt(db, card.id, 2);
    setStepStatus(db, card.id, itemId, 'paused', 'user');
    expect(statusesOf(db, card.id)[1]).toBe('paused');
    setStepStatus(db, card.id, itemId, 'in-progress', 'user');
    expect(statusesOf(db, card.id)[1]).toBe('in-progress');
  });

  it('resumes a paused step into the status it had before the pause', () => {
    const { db, card } = cardWithPlan();
    startPlanItem(db, card.id, 2);
    setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'paused', 'user');
    setStepStatus(db, card.id, itemIdAt(db, card.id, 2), 'paused', 'user');
    resumeStep(db, card.id, itemIdAt(db, card.id, 1));
    resumeStep(db, card.id, itemIdAt(db, card.id, 2));
    expect(statusesOf(db, card.id)).toEqual(['waiting', 'in-progress', 'waiting']);
  });

  it('clears the pause when the session starts or checks the step', () => {
    const { db, card } = cardWithPlan();
    setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'paused', 'user');
    setStepStatus(db, card.id, itemIdAt(db, card.id, 2), 'paused', 'user');
    startPlanItem(db, card.id, 1);
    setPlanItemDone(db, card.id, 2, true, sessionId);
    expect(statusesOf(db, card.id)).toEqual(['in-progress', 'done', 'waiting']);
    expect(listPlanItems(db, card.id).map((item) => item.pausedAt)).toEqual([null, null, null]);
  });
});

describe('paused steps and auto-send', () => {
  function autoSendCard() {
    const { db, card } = cardWithPlan();
    updateCard(db, card.id, { autoSend: true });
    return { db, card };
  }

  it('holds a paused step back from auto-send until it is resumed', () => {
    const { db, card } = autoSendCard();
    const added = addPlanItem(db, card.id, 'Write the notes');
    setStepStatus(db, card.id, added.id, 'paused', 'user');
    expect(stepsAwaitingSend(db, card.id)).toEqual([]);
    expect(cardsWithStepsAwaitingSend(db)).toEqual([]);
    setStepStatus(db, card.id, added.id, 'waiting', 'user');
    expect(stepsAwaitingSend(db, card.id).map((item) => item.text)).toEqual(['Write the notes']);
  });

  it('does not auto-send a step the user marked in progress', () => {
    const { db, card } = autoSendCard();
    const added = addPlanItem(db, card.id, 'Write the notes');
    setStepStatus(db, card.id, added.id, 'in-progress', 'user');
    expect(stepsAwaitingSend(db, card.id)).toEqual([]);
  });
});

describe('statuses of next steps in card summaries', () => {
  it('names the status of each next step and lists paused steps last', () => {
    const { db, card } = cardWithPlan();
    sessionOnCard(db, card.id);
    setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'paused', 'user');
    startPlanItem(db, card.id, 3);
    expect(listCardSummaries(db)[0]?.nextSteps).toEqual([
      expect.objectContaining({ text: 'Ship', status: 'in-progress' }),
      expect.objectContaining({ text: 'Patch', status: 'waiting' }),
      expect.objectContaining({ text: 'Reproduce', status: 'paused' }),
    ]);
    recordQuestion(db, sessionId, 'Pick one');
    expect(listCardSummaries(db)[0]?.nextSteps[0]).toEqual(
      expect.objectContaining({ text: 'Ship', status: 'needs-you' }),
    );
  });

  it('derives the statuses only from the sessions the reader sees', () => {
    const { db, card } = cardWithPlan();
    sessionOnCard(db, card.id);
    setStepStatus(db, card.id, itemIdAt(db, card.id, 1), 'paused', 'user');
    startPlanItem(db, card.id, 3);
    const seesNoSession = () => false;
    const statusesSeen = () =>
      listCardSummaries(db, {}, seesNoSession)[0]?.nextSteps.map((step) => step.status);
    recordQuestion(db, sessionId, 'Pick one');
    expect(statusesSeen()).toEqual(['in-progress', 'waiting', 'paused']);
    pauseSession(db, sessionId, 'manual', null);
    expect(statusesSeen()).toEqual(['in-progress', 'waiting', 'paused']);
    expect(listCardSummaries(db, {}, () => true)[0]?.nextSteps[0]?.status).toBe('paused');
  });

  it('agrees with the Plan of a reader who sees an older session but not the current one', () => {
    const { db, card } = cardWithPlan();
    sessionOnCard(db, card.id);
    pauseSession(db, sessionId, 'manual', null);
    const ownerSessionId = '9a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
    recordSession(db, {
      id: ownerSessionId,
      projectId: card.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: card.id,
    });
    recordQuestion(db, ownerSessionId, 'Pick one');
    startPlanItem(db, card.id, 2);
    const sees = (id: string) => id === sessionId;
    const view = getCardView(db, card.id);
    const seenView = {
      ...view,
      sessions: view.sessions.filter((session) => sees(session.id)),
      question: null,
    };
    const planStatuses = stepStatusesOfView(seenView);
    const nextSteps = listCardSummaries(db, {}, sees)[0]?.nextSteps ?? [];
    expect(nextSteps.map((step) => [step.text, step.status])).toEqual(
      nextSteps.map((step) => [step.text, planStatuses.get(step.id)]),
    );
    expect(nextSteps[0]).toMatchObject({ text: 'Patch', status: 'paused' });
  });
});

describe('the completion time of a step', () => {
  it('records when a step was checked and forgets it when the step is unchecked', () => {
    const { db, card } = cardWithPlan();
    const before = new Date().toISOString();
    const checked = setPlanItemDone(db, card.id, 1, true, sessionId);
    expect(checked.doneAt !== null && checked.doneAt >= before).toBe(true);
    expect(setPlanItemDone(db, card.id, 1, false, 'user').doneAt).toBeNull();
  });

  it('records it when the board marks a step done and forgets it when the step reopens', () => {
    const { db, card } = cardWithPlan();
    const itemId = itemIdAt(db, card.id, 2);
    expect(setStepStatus(db, card.id, itemId, 'done', 'user').doneAt).not.toBeNull();
    expect(setStepStatus(db, card.id, itemId, 'in-progress', 'user').doneAt).toBeNull();
  });
});
