import { describe, expect, it } from 'vitest';
import { createCard } from '../src/cards.ts';
import { PlanItemNotFound, SubstepNotFound } from '../src/errors.ts';
import { deletePlanItem, listPlanItems, restorePlanItem, setPlanItemDone } from '../src/plan.ts';
import { addPlanList, deletePlanList } from '../src/plan-lists.ts';
import { ensureProject } from '../src/projects.ts';
import {
  addSubstep,
  deleteSubstep,
  editSubstep,
  moveSubstep,
  restoreSubstep,
  setSubstepDone,
  substepAt,
  substepPositionBeside,
} from '../src/substeps.ts';
import { substepNumber } from '../src/types.ts';
import { tempDatabase } from './temp-database.ts';

function cardWithSubsteps(texts: readonly string[] = ['Schema', 'Routes', 'Screen']) {
  const db = tempDatabase();
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Reproduce', 'Build', 'Ship'],
  });
  const build = listPlanItems(db, card.id).find((item) => item.text === 'Build');
  if (build === undefined) throw new Error('No step Build');
  const substeps = texts.map((text) => addSubstep(db, card.id, build.id, text, 'user'));
  const idOf = (text: string): number => {
    const substep = substeps.find((candidate) => candidate.text === text);
    if (substep === undefined) throw new Error(`No sub-step ${text}`);
    return substep.id;
  };
  const shown = () =>
    listPlanItems(db, card.id).flatMap((step) =>
      step.substeps.map((substep) => `${substepNumber(step, substep)} ${substep.text}`),
    );
  return { db, cardId: card.id, stepId: build.id, idOf, shown };
}

describe('sub-steps of a step', () => {
  it('come with their step, numbered after it', () => {
    expect(cardWithSubsteps().shown()).toEqual(['2.1 Schema', '2.2 Routes', '2.3 Screen']);
  });

  it('are not added twice by a repeated request', () => {
    const { db, cardId, stepId, shown } = cardWithSubsteps([]);
    const first = addSubstep(db, cardId, stepId, 'Schema', 'user', 'request-1');
    expect(addSubstep(db, cardId, stepId, 'Schema', 'user', 'request-1')).toEqual(first);
    expect(shown()).toEqual(['2.1 Schema']);
  });

  it('are not added to a step of another card or a deleted step', () => {
    const { db, cardId, stepId } = cardWithSubsteps();
    expect(() => addSubstep(db, cardId, 999, 'Lost', 'user')).toThrow(PlanItemNotFound);
    deletePlanItem(db, cardId, stepId);
    expect(() => addSubstep(db, cardId, stepId, 'Lost', 'user')).toThrow(PlanItemNotFound);
  });

  it('remember who checked them and forget it when unchecked', () => {
    const { db, cardId, idOf } = cardWithSubsteps();
    const checked = setSubstepDone(db, cardId, idOf('Schema'), true, 'session-1');
    expect(checked).toMatchObject({ done: true, doneBy: 'session-1' });
    expect(checked.doneAt).not.toBeNull();
    expect(setSubstepDone(db, cardId, idOf('Schema'), false, 'user')).toMatchObject({
      done: false,
      doneAt: null,
      doneBy: null,
    });
  });

  it('keep their first check when checked again', () => {
    const { db, cardId, idOf } = cardWithSubsteps();
    const checked = setSubstepDone(db, cardId, idOf('Schema'), true, 'session-1');
    expect(setSubstepDone(db, cardId, idOf('Schema'), true, 'user')).toEqual(checked);
  });

  it('do not check their step, and stay open when the step is checked', () => {
    const { db, cardId, idOf } = cardWithSubsteps(['Schema', 'Routes']);
    setSubstepDone(db, cardId, idOf('Schema'), true, 'user');
    expect(setPlanItemDone(db, cardId, 2, true, 'user').substeps.map(({ done }) => done)).toEqual([
      true,
      false,
    ]);
    setPlanItemDone(db, cardId, 2, false, 'user');
    setSubstepDone(db, cardId, idOf('Routes'), true, 'user');
    expect(listPlanItems(db, cardId)[1]?.done).toBe(false);
  });

  it('remember who reworded them', () => {
    const { db, cardId, idOf } = cardWithSubsteps();
    expect(editSubstep(db, cardId, idOf('Routes'), 'Routes and undo', 'session-1')).toMatchObject({
      text: 'Routes and undo',
      editedBy: 'session-1',
    });
  });

  it('move within their step', () => {
    const { db, cardId, idOf, shown } = cardWithSubsteps();
    moveSubstep(db, cardId, idOf('Screen'), 1);
    expect(shown()).toEqual(['2.1 Screen', '2.2 Schema', '2.3 Routes']);
    moveSubstep(db, cardId, idOf('Screen'), 3);
    expect(shown()).toEqual(['2.1 Schema', '2.2 Routes', '2.3 Screen']);
    expect(() => moveSubstep(db, cardId, idOf('Screen'), 4)).toThrow('no sub-step 2.4');
  });

  it('find their place beside another sub-step of the same step only', () => {
    const { db, cardId, idOf } = cardWithSubsteps();
    const beside = (text: string, anchor: string, side: 'before' | 'after') =>
      substepPositionBeside(db, cardId, idOf(text), idOf(anchor), side);
    expect(beside('Schema', 'Screen', 'after')).toBe(3);
    expect(beside('Schema', 'Screen', 'before')).toBe(2);
    expect(beside('Screen', 'Schema', 'before')).toBe(1);
    const [reproduce] = listPlanItems(db, cardId);
    const elsewhere = addSubstep(db, cardId, reproduce?.id ?? 0, 'Elsewhere', 'user');
    expect(() => substepPositionBeside(db, cardId, idOf('Schema'), elsewhere.id, 'before')).toThrow(
      SubstepNotFound,
    );
  });

  it('close the gap when one is deleted and take their place back when restored', () => {
    const { db, cardId, idOf, shown } = cardWithSubsteps();
    deleteSubstep(db, cardId, idOf('Schema'));
    expect(shown()).toEqual(['2.1 Routes', '2.2 Screen']);
    expect(() => setSubstepDone(db, cardId, idOf('Schema'), true, 'user')).toThrow(SubstepNotFound);
    restoreSubstep(db, cardId, idOf('Schema'));
    restoreSubstep(db, cardId, idOf('Schema'));
    expect(shown()).toEqual(['2.1 Schema', '2.2 Routes', '2.3 Screen']);
  });

  it('go away and come back with their step', () => {
    const { db, cardId, stepId, idOf, shown } = cardWithSubsteps();
    deletePlanItem(db, cardId, stepId);
    expect(() => editSubstep(db, cardId, idOf('Schema'), 'x', 'user')).toThrow(SubstepNotFound);
    restorePlanItem(db, cardId, stepId);
    expect(shown()).toEqual(['2.1 Schema', '2.2 Routes', '2.3 Screen']);
  });

  it('are found by their shown number in a list', () => {
    const { db, cardId } = cardWithSubsteps();
    expect(substepAt(db, cardId, 2, 2).text).toBe('Routes');
    expect(() => substepAt(db, cardId, 2, 9)).toThrow('Card #1 has no sub-step 2.9');
    const later = addPlanList(db, cardId, 'Later');
    expect(() => substepAt(db, cardId, 2, 2, later.id)).toThrow(SubstepNotFound);
  });

  it('do not keep a list from being deleted with its steps', () => {
    const { db, cardId, stepId } = cardWithSubsteps();
    addPlanList(db, cardId, 'Later');
    const listId = listPlanItems(db, cardId).find((step) => step.id === stepId)?.listId ?? 0;
    deletePlanList(db, cardId, listId, 'with-steps');
    expect(listPlanItems(db, cardId)).toEqual([]);
  });
});
