import { describe, expect, it } from 'vitest';
import { getCardView } from '../src/card-view.ts';
import { createCard, getCard, updateCard } from '../src/cards.ts';
import { PlanItemAlreadyDone, PlanItemNotFound } from '../src/errors.ts';
import {
  addPlanItem,
  cardsWithStepsAwaitingSend,
  deletePlanItem,
  listPlanItems,
  markStepsSent,
  setPlanItemDone,
  startPlanItem,
  stepsAwaitingSend,
} from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import { recordSession } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

const agentSession = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const otherSession = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function cardWithPlan(items: readonly string[] = ['Reproduce', 'Patch', 'Ship']) {
  const db = tempDatabase();
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items,
  });
  return { db, card };
}

function startedSteps(db: ReturnType<typeof tempDatabase>, cardId: number): string[] {
  return listPlanItems(db, cardId)
    .filter((item) => item.startedAt !== null)
    .map((item) => item.text);
}

function sessionOnCard(db: ReturnType<typeof tempDatabase>, cardId: number, id: string) {
  recordSession(db, {
    id,
    projectId: getCard(db, cardId).projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
  });
}

describe('starting a step', () => {
  it('marks the step the agent works on', () => {
    const { db, card } = cardWithPlan();
    expect(startPlanItem(db, card.id, 2)).toMatchObject({ text: 'Patch' });
    expect(startedSteps(db, card.id)).toEqual(['Patch']);
    expect(listPlanItems(db, card.id)[1]?.startedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('refuses to start a step that is already done', () => {
    const { db, card } = cardWithPlan();
    setPlanItemDone(db, card.id, 1, true, 'user');
    expect(() => startPlanItem(db, card.id, 1)).toThrow(PlanItemAlreadyDone);
    expect(startedSteps(db, card.id)).toEqual([]);
  });

  it('leaves only the latest started step marked on the card', () => {
    const { db, card } = cardWithPlan();
    startPlanItem(db, card.id, 1);
    startPlanItem(db, card.id, 3);
    expect(startedSteps(db, card.id)).toEqual(['Ship']);
  });

  it('leaves the started step of another card alone', () => {
    const { db, card } = cardWithPlan();
    const other = createCard(db, {
      projectId: card.projectId,
      title: 'Other',
      createdBy: 'user',
      items: ['Elsewhere'],
    });
    startPlanItem(db, other.id, 1);
    startPlanItem(db, card.id, 1);
    expect(startedSteps(db, other.id)).toEqual(['Elsewhere']);
  });

  it('clears the mark when the step is checked', () => {
    const { db, card } = cardWithPlan();
    startPlanItem(db, card.id, 2);
    setPlanItemDone(db, card.id, 2, true, agentSession);
    expect(startedSteps(db, card.id)).toEqual([]);
  });

  it('refuses a step number the card does not have', () => {
    const { db, card } = cardWithPlan();
    expect(() => startPlanItem(db, card.id, 4)).toThrow(PlanItemNotFound);
  });

  it('refuses a deleted step', () => {
    const { db, card } = cardWithPlan(['Only']);
    deletePlanItem(db, card.id, listPlanItems(db, card.id)[0]?.id ?? 0);
    expect(() => startPlanItem(db, card.id, 1)).toThrow(PlanItemNotFound);
  });
});

describe('who added a step', () => {
  it('records the user by default and the session that added it otherwise', () => {
    const { db, card } = cardWithPlan([]);
    expect(addPlanItem(db, card.id, 'By hand').addedBy).toBe('user');
    expect(addPlanItem(db, card.id, 'By agent', agentSession).addedBy).toBe(agentSession);
  });
});

describe('sending new steps automatically', () => {
  it('is off for a new card and can be turned on', () => {
    const { db, card } = cardWithPlan();
    expect(card.autoSend).toBe(false);
    expect(updateCard(db, card.id, { autoSend: true }).autoSend).toBe(true);
    expect(getCardView(db, card.id).card.autoSend).toBe(true);
  });

  it('keeps a step added while it is off from being sent', () => {
    const { db, card } = cardWithPlan([]);
    addPlanItem(db, card.id, 'Quiet');
    expect(cardsWithStepsAwaitingSend(db)).toEqual([]);
  });

  it('holds a step the user adds while it is on until it is sent', () => {
    const { db, card } = cardWithPlan(['Existing']);
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Fresh');
    addPlanItem(db, card.id, 'Fresher');
    expect(cardsWithStepsAwaitingSend(db)).toEqual([card.id]);
    expect(stepsAwaitingSend(db, card.id).map((item) => item.text)).toEqual(['Fresh', 'Fresher']);
  });

  it("holds a step another session adds but not one the card's own session adds", () => {
    const { db, card } = cardWithPlan([]);
    sessionOnCard(db, card.id, agentSession);
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Own idea', agentSession);
    addPlanItem(db, card.id, 'From elsewhere', otherSession);
    expect(stepsAwaitingSend(db, card.id).map((item) => item.text)).toEqual(['From elsewhere']);
  });

  it('stops holding steps once they are sent', () => {
    const { db, card } = cardWithPlan([]);
    updateCard(db, card.id, { autoSend: true });
    const fresh = addPlanItem(db, card.id, 'Fresh');
    markStepsSent(db, card.id, [fresh.id]);
    expect(cardsWithStepsAwaitingSend(db)).toEqual([]);
  });

  it('stops holding steps that were checked or deleted before they were sent', () => {
    const { db, card } = cardWithPlan([]);
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Checked');
    const deleted = addPlanItem(db, card.id, 'Deleted');
    setPlanItemDone(db, card.id, 1, true, 'user');
    deletePlanItem(db, card.id, deleted.id);
    expect(stepsAwaitingSend(db, card.id)).toEqual([]);
    expect(cardsWithStepsAwaitingSend(db)).toEqual([]);
  });

  it('forgets the held steps when it is turned off', () => {
    const { db, card } = cardWithPlan([]);
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Fresh');
    updateCard(db, card.id, { autoSend: false });
    updateCard(db, card.id, { autoSend: true });
    expect(cardsWithStepsAwaitingSend(db)).toEqual([]);
  });
});
