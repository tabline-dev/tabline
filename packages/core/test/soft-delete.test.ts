import { describe, expect, it } from 'vitest';
import { getCardView, listCardSummaries } from '../src/card-view.ts';
import { cardExists, createCard, deleteEmptyCard, getCard } from '../src/cards.ts';
import { NoteNotFound, PlanItemNotFound } from '../src/errors.ts';
import { addNote, deleteNote, listNotes, restoreNote } from '../src/notes.ts';
import {
  addPlanItem,
  deletePlanItem,
  forgetStepStart,
  listPlanItems,
  movePlanItem,
  restorePlanItem,
  setPlanItemDone,
  startPlanItem,
} from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import { tempDatabase } from './temp-database.ts';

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

function idOfStep(db: ReturnType<typeof tempDatabase>, cardId: number, itemText: string): number {
  const item = listPlanItems(db, cardId).find((candidate) => candidate.text === itemText);
  if (item === undefined) throw new Error(`No step ${itemText}`);
  return item.id;
}

function numberedSteps(db: ReturnType<typeof tempDatabase>, cardId: number): string[] {
  return listPlanItems(db, cardId).map((item) => `${String(item.position)}. ${item.text}`);
}

describe('deleting a step', () => {
  it('drops the step from the plan and numbers the rest without a gap', () => {
    const { db, card } = cardWithPlan();
    expect(deletePlanItem(db, card.id, idOfStep(db, card.id, 'Patch'))).toMatchObject({
      text: 'Patch',
    });
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Ship']);
  });

  it('adds a new step right after the last step still shown', () => {
    const { db, card } = cardWithPlan();
    deletePlanItem(db, card.id, idOfStep(db, card.id, 'Ship'));
    expect(addPlanItem(db, card.id, 'Deploy').position).toBe(3);
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Patch', '3. Deploy']);
  });

  it('checks and moves steps by their shown number while another step is deleted', () => {
    const { db, card } = cardWithPlan();
    deletePlanItem(db, card.id, idOfStep(db, card.id, 'Reproduce'));
    expect(setPlanItemDone(db, card.id, 1, true, 'user').text).toBe('Patch');
    movePlanItem(db, card.id, 2, 1);
    expect(numberedSteps(db, card.id)).toEqual(['1. Ship', '2. Patch']);
  });

  it('refuses to delete a step that is already deleted', () => {
    const { db, card } = cardWithPlan();
    const patchId = idOfStep(db, card.id, 'Patch');
    deletePlanItem(db, card.id, patchId);
    expect(() => deletePlanItem(db, card.id, patchId)).toThrow(PlanItemNotFound);
  });

  it('refuses a step of another card', () => {
    const { db, card } = cardWithPlan();
    const other = createCard(db, { projectId: card.projectId, title: 'Other', createdBy: 'user' });
    expect(() => deletePlanItem(db, other.id, idOfStep(db, card.id, 'Patch'))).toThrow(
      PlanItemNotFound,
    );
  });

  it('moves the card updated time forward', () => {
    const { db, card } = cardWithPlan();
    db.prepare("UPDATE card SET updated_at = '2000-01-01T00:00:00.000Z'").run();
    deletePlanItem(db, card.id, idOfStep(db, card.id, 'Patch'));
    expect(getCard(db, card.id).updatedAt > '2000-01-01T00:00:00.000Z').toBe(true);
  });
});

describe('restoring a step', () => {
  it('puts the step back at the number it had', () => {
    const { db, card } = cardWithPlan();
    const patchId = idOfStep(db, card.id, 'Patch');
    deletePlanItem(db, card.id, patchId);
    expect(restorePlanItem(db, card.id, patchId)).toMatchObject({ position: 2, text: 'Patch' });
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Patch', '3. Ship']);
  });

  it('keeps whether the step was done', () => {
    const { db, card } = cardWithPlan();
    setPlanItemDone(db, card.id, 2, true, 'user');
    const patchId = idOfStep(db, card.id, 'Patch');
    deletePlanItem(db, card.id, patchId);
    expect(restorePlanItem(db, card.id, patchId).done).toBe(true);
  });

  it('puts the step at the end when the plan has since grown shorter than its number', () => {
    const { db, card } = cardWithPlan();
    const shipId = idOfStep(db, card.id, 'Ship');
    deletePlanItem(db, card.id, shipId);
    deletePlanItem(db, card.id, idOfStep(db, card.id, 'Patch'));
    expect(restorePlanItem(db, card.id, shipId).position).toBe(2);
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Ship']);
  });

  it('puts two steps deleted from the same number back in place when the later deletion is undone first', () => {
    const { db, card } = cardWithPlan();
    const patchId = idOfStep(db, card.id, 'Patch');
    const shipId = idOfStep(db, card.id, 'Ship');
    deletePlanItem(db, card.id, patchId);
    deletePlanItem(db, card.id, shipId);
    restorePlanItem(db, card.id, shipId);
    restorePlanItem(db, card.id, patchId);
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Patch', '3. Ship']);
  });

  it('puts the step restored last in front when two steps deleted from one number are restored in deletion order', () => {
    const { db, card } = cardWithPlan();
    const patchId = idOfStep(db, card.id, 'Patch');
    const shipId = idOfStep(db, card.id, 'Ship');
    deletePlanItem(db, card.id, patchId);
    deletePlanItem(db, card.id, shipId);
    restorePlanItem(db, card.id, patchId);
    restorePlanItem(db, card.id, shipId);
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Ship', '3. Patch']);
  });

  it('leaves a step that was not deleted where it is', () => {
    const { db, card } = cardWithPlan();
    expect(restorePlanItem(db, card.id, idOfStep(db, card.id, 'Ship')).position).toBe(3);
    expect(numberedSteps(db, card.id)).toEqual(['1. Reproduce', '2. Patch', '3. Ship']);
  });

  it('throws PlanItemNotFound for a step the card never had', () => {
    const { db, card } = cardWithPlan();
    expect(() => restorePlanItem(db, card.id, 999)).toThrow(PlanItemNotFound);
  });
});

describe('deleting a note', () => {
  it('hides the note and shows it again in its place when restored', () => {
    const { db, card } = cardWithPlan([]);
    addNote(db, card.id, 'user', 'first');
    const second = addNote(db, card.id, 'user', 'second');
    addNote(db, card.id, 'user', 'third');
    expect(deleteNote(db, card.id, second.id).body).toBe('second');
    expect(listNotes(db, card.id).map((note) => note.body)).toEqual(['first', 'third']);
    expect(restoreNote(db, card.id, second.id).body).toBe('second');
    expect(listNotes(db, card.id).map((note) => note.body)).toEqual(['first', 'second', 'third']);
  });

  it('refuses to delete a note that is already deleted', () => {
    const { db, card } = cardWithPlan([]);
    const note = addNote(db, card.id, 'user', 'once');
    deleteNote(db, card.id, note.id);
    expect(() => deleteNote(db, card.id, note.id)).toThrow(NoteNotFound);
  });

  it('throws NoteNotFound for a note of another card', () => {
    const { db, card } = cardWithPlan([]);
    const other = createCard(db, { projectId: card.projectId, title: 'Other', createdBy: 'user' });
    const note = addNote(db, card.id, 'user', 'mine');
    expect(() => deleteNote(db, other.id, note.id)).toThrow(NoteNotFound);
    expect(() => restoreNote(db, other.id, note.id)).toThrow(NoteNotFound);
  });
});

describe('deleted steps and notes', () => {
  it('are left out of the card view and the plan counts', () => {
    const { db, card } = cardWithPlan();
    setPlanItemDone(db, card.id, 2, true, 'user');
    deletePlanItem(db, card.id, idOfStep(db, card.id, 'Patch'));
    deleteNote(db, card.id, addNote(db, card.id, 'user', 'gone').id);
    const view = getCardView(db, card.id);
    expect(view.items.map((item) => item.text)).toEqual(['Reproduce', 'Ship']);
    expect(view.notes).toEqual([]);
    expect(listCardSummaries(db)[0]).toMatchObject({ itemCount: 2, doneCount: 0 });
  });

  it('do not keep an otherwise empty card from being deleted', () => {
    const { db, card } = cardWithPlan(['Only']);
    deletePlanItem(db, card.id, idOfStep(db, card.id, 'Only'));
    deleteNote(db, card.id, addNote(db, card.id, 'user', 'gone').id);
    deleteEmptyCard(db, card.id);
    expect(cardExists(db, card.id)).toBe(false);
  });
});

describe('forgetting the start of a cancelled step', () => {
  it('brings a deleted step back as open, not in progress', () => {
    const { db, card } = cardWithPlan();
    const patch = idOfStep(db, card.id, 'Patch');
    startPlanItem(db, card.id, 2);
    deletePlanItem(db, card.id, patch);
    forgetStepStart(db, card.id, patch);
    restorePlanItem(db, card.id, patch);
    expect(listPlanItems(db, card.id).find((item) => item.id === patch)?.startedAt).toBeNull();
  });
});
