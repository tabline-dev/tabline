import { describe, expect, it } from 'vitest';
import { recordPendingAttachment } from '../src/attachments.ts';
import { getCardView, listCardSummaries } from '../src/card-view.ts';
import { createCard, updateCard } from '../src/cards.ts';
import {
  LastPlanList,
  PlanItemNotFound,
  PlanListNameInvalid,
  PlanListNameTaken,
  PlanListNotEmpty,
  PlanListNotFound,
} from '../src/errors.ts';
import {
  addPlanItem,
  deletePlanItem,
  editPlanItem,
  listPlanItems,
  markStepsSent,
  movePlanItem,
  moveStepToList,
  positionBeside,
  restorePlanItem,
  setPlanItemDone,
  startPlanItem,
  stepsAwaitingSend,
  stepsOfList,
} from '../src/plan.ts';
import {
  addPlanList,
  deletePlanList,
  listPlanLists,
  movePlanList,
  planListNamed,
  renamePlanList,
  setWorkingList,
  workingListIdOf,
} from '../src/plan-lists.ts';
import { ensureProject } from '../src/projects.ts';
import { tempDatabase } from './temp-database.ts';

function cardWithPlan(items: readonly string[] = ['Reproduce', 'Patch']) {
  const db = tempDatabase();
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items,
  });
  return { db, card };
}

function namesOf(db: ReturnType<typeof tempDatabase>, cardId: number) {
  return listPlanLists(db, cardId).map((list) => (list.working ? `*${list.name}` : list.name));
}

describe('plan lists of a card', () => {
  it('starts every card with one working list called Main holding its steps', () => {
    const { db, card } = cardWithPlan();
    const [main] = listPlanLists(db, card.id);
    expect(listPlanLists(db, card.id)).toEqual([
      { id: main?.id, cardId: card.id, name: 'Main', position: 1, working: true },
    ]);
    expect(workingListIdOf(db, card.id)).toBe(main?.id);
    expect(listPlanItems(db, card.id).map((item) => item.listId)).toEqual([main?.id, main?.id]);
  });

  it('adds lists after the existing ones and keeps Main the working list', () => {
    const { db, card } = cardWithPlan();
    addPlanList(db, card.id, '  Bugs ');
    addPlanList(db, card.id, 'Ideas');
    expect(namesOf(db, card.id)).toEqual(['*Main', 'Bugs', 'Ideas']);
  });

  it('refuses a list without a name, an overlong name or a name the card already has', () => {
    const { db, card } = cardWithPlan();
    addPlanList(db, card.id, 'Bugs');
    expect(() => addPlanList(db, card.id, '   ')).toThrow(PlanListNameInvalid);
    expect(() => addPlanList(db, card.id, 'x'.repeat(41))).toThrow(PlanListNameInvalid);
    expect(() => addPlanList(db, card.id, 'bugs')).toThrow(PlanListNameTaken);
    expect(() => renamePlanList(db, card.id, workingListIdOf(db, card.id), 'BUGS')).toThrow(
      PlanListNameTaken,
    );
  });

  it('renames a list, Main included, and keeps the same name on its own list allowed', () => {
    const { db, card } = cardWithPlan();
    const main = workingListIdOf(db, card.id);
    expect(renamePlanList(db, card.id, main, 'Work').name).toBe('Work');
    expect(renamePlanList(db, card.id, main, 'work').name).toBe('work');
    expect(namesOf(db, card.id)).toEqual(['*work']);
  });

  it('finds a list by name ignoring case and names the lists it has when none matches', () => {
    const { db, card } = cardWithPlan();
    const bugs = addPlanList(db, card.id, 'Баги');
    expect(planListNamed(db, card.id, 'баги').id).toBe(bugs.id);
    expect(() => planListNamed(db, card.id, 'Ideas')).toThrow(
      'Card #1 has no plan list "Ideas" (lists: Main, Баги)',
    );
  });

  it('moves a list to another place among the lists', () => {
    const { db, card } = cardWithPlan();
    const bugs = addPlanList(db, card.id, 'Bugs');
    addPlanList(db, card.id, 'Ideas');
    movePlanList(db, card.id, bugs.id, 3);
    expect(namesOf(db, card.id)).toEqual(['*Main', 'Ideas', 'Bugs']);
    movePlanList(db, card.id, bugs.id, 1);
    expect(namesOf(db, card.id)).toEqual(['Bugs', '*Main', 'Ideas']);
    expect(listPlanLists(db, card.id).map((list) => list.position)).toEqual([1, 2, 3]);
    expect(() => movePlanList(db, card.id, bugs.id, 4)).toThrow(PlanListNotFound);
  });

  it('makes another list the working one', () => {
    const { db, card } = cardWithPlan();
    const bugs = addPlanList(db, card.id, 'Bugs');
    expect(setWorkingList(db, card.id, bugs.id).working).toBe(true);
    expect(namesOf(db, card.id)).toEqual(['Main', '*Bugs']);
    expect(workingListIdOf(db, card.id)).toBe(bugs.id);
  });

  it('refuses a list of another card', () => {
    const { db, card } = cardWithPlan();
    const other = createCard(db, { projectId: card.projectId, title: 'Other', createdBy: 'user' });
    const foreign = workingListIdOf(db, other.id);
    expect(() => setWorkingList(db, card.id, foreign)).toThrow(PlanListNotFound);
    expect(() => addPlanItem(db, card.id, 'Sneak', 'user', { listId: foreign })).toThrow(
      PlanListNotFound,
    );
  });
});

describe('deleting a plan list', () => {
  it('deletes an empty list and refuses one with steps unless its steps go too', () => {
    const { db, card } = cardWithPlan();
    const empty = addPlanList(db, card.id, 'Empty');
    const bugs = addPlanList(db, card.id, 'Bugs');
    addPlanItem(db, card.id, 'Crash', 'user', { listId: bugs.id });
    deletePlanList(db, card.id, empty.id, 'only-if-empty');
    expect(() => {
      deletePlanList(db, card.id, bugs.id, 'only-if-empty');
    }).toThrow(PlanListNotEmpty);
    deletePlanList(db, card.id, bugs.id, 'with-steps');
    expect(namesOf(db, card.id)).toEqual(['*Main']);
    expect(listPlanItems(db, card.id).map((item) => item.text)).toEqual(['Reproduce', 'Patch']);
  });

  it('removes the steps of a deleted list, their deleted ones and attachments included', () => {
    const { db, card } = cardWithPlan();
    const bugs = addPlanList(db, card.id, 'Bugs');
    const file = recordPendingAttachment(db, {
      cardId: card.id,
      name: 'crash.png',
      mime: 'image/png',
      size: 4,
      storedName: `${String(card.id)}/crash.png`,
      createdBy: 'user',
    });
    addPlanItem(db, card.id, 'Crash', 'user', { listId: bugs.id, attachmentIds: [file.id] });
    const gone = addPlanItem(db, card.id, 'Gone', 'user', { listId: bugs.id });
    deletePlanItem(db, card.id, gone.id);
    deletePlanList(db, card.id, bugs.id, 'with-steps');
    expect(
      db.prepare('SELECT count(*) AS steps FROM plan_item WHERE list_id = ?').get(bugs.id),
    ).toEqual({ steps: 0 });
    expect(db.prepare('SELECT count(*) AS files FROM attachment').get()).toEqual({ files: 0 });
  });

  it('keeps the last list and hands the working mark to the first list left', () => {
    const { db, card } = cardWithPlan([]);
    const main = workingListIdOf(db, card.id);
    expect(() => {
      deletePlanList(db, card.id, main, 'with-steps');
    }).toThrow(LastPlanList);
    const bugs = addPlanList(db, card.id, 'Bugs');
    addPlanList(db, card.id, 'Ideas');
    setWorkingList(db, card.id, bugs.id);
    deletePlanList(db, card.id, bugs.id, 'only-if-empty');
    expect(namesOf(db, card.id)).toEqual(['*Main', 'Ideas']);
    expect(listPlanLists(db, card.id).map((list) => list.position)).toEqual([1, 2]);
  });
});

describe('steps in several lists', () => {
  function cardWithBugs() {
    const { db, card } = cardWithPlan();
    const bugs = addPlanList(db, card.id, 'Bugs');
    addPlanItem(db, card.id, 'Crash', 'user', { listId: bugs.id });
    addPlanItem(db, card.id, 'Typo', 'user', { listId: bugs.id });
    return { db, card, bugs };
  }

  it('numbers each list from 1 and adds to the working list by default', () => {
    const { db, card, bugs } = cardWithBugs();
    expect(addPlanItem(db, card.id, 'Ship').position).toBe(3);
    expect(stepsOfList(db, card.id, bugs.id).map((item) => [item.position, item.text])).toEqual([
      [1, 'Crash'],
      [2, 'Typo'],
    ]);
    setWorkingList(db, card.id, bugs.id);
    expect(addPlanItem(db, card.id, 'Leak').position).toBe(3);
  });

  it('acts on step numbers of the working list unless another list is named', () => {
    const { db, card, bugs } = cardWithBugs();
    expect(setPlanItemDone(db, card.id, 1, true, 'user').text).toBe('Reproduce');
    expect(setPlanItemDone(db, card.id, 1, true, 'user', bugs.id).text).toBe('Crash');
    expect(startPlanItem(db, card.id, 2, 'only-this', bugs.id).text).toBe('Typo');
    expect(editPlanItem(db, card.id, 2, 'Typo in title', 'user', bugs.id).text).toBe(
      'Typo in title',
    );
    expect(editPlanItem(db, card.id, 2, 'Patch it', 'user').text).toBe('Patch it');
    expect(() => setPlanItemDone(db, card.id, 3, true, 'user', bugs.id)).toThrow(PlanItemNotFound);
  });

  it('moves and deletes a step within its own list only', () => {
    const { db, card, bugs } = cardWithBugs();
    const moved = movePlanItem(db, card.id, 2, 1, bugs.id);
    expect(moved.map((item) => item.text)).toEqual(['Typo', 'Crash']);
    expect(stepsOfList(db, card.id, workingListIdOf(db, card.id)).map((item) => item.text)).toEqual(
      ['Reproduce', 'Patch'],
    );
    const typo = moved[0];
    deletePlanItem(db, card.id, typo?.id ?? 0);
    expect(stepsOfList(db, card.id, bugs.id).map((item) => item.position)).toEqual([1]);
    restorePlanItem(db, card.id, typo?.id ?? 0);
    expect(stepsOfList(db, card.id, bugs.id).map((item) => item.text)).toEqual(['Typo', 'Crash']);
    expect(listPlanItems(db, card.id).map((item) => item.position)).toEqual([1, 2, 1, 2]);
  });

  it('refuses to place a step beside a step of another list', () => {
    const { db, card, bugs } = cardWithBugs();
    const [crash] = stepsOfList(db, card.id, bugs.id);
    const [reproduce] = listPlanItems(db, card.id);
    expect(() => positionBeside(db, card.id, crash?.id ?? 0, reproduce?.id ?? 0, 'after')).toThrow(
      PlanItemNotFound,
    );
  });

  it('moves a step to the end of another list and closes the gap it leaves', () => {
    const { db, card, bugs } = cardWithBugs();
    const [reproduce] = listPlanItems(db, card.id);
    const moved = moveStepToList(db, card.id, reproduce?.id ?? 0, bugs.id);
    expect(moved).toMatchObject({ listId: bugs.id, position: 3, text: 'Reproduce' });
    expect(listPlanItems(db, card.id).map((item) => [item.position, item.text])).toEqual([
      [1, 'Patch'],
      [1, 'Crash'],
      [2, 'Typo'],
      [3, 'Reproduce'],
    ]);
  });

  it('auto-sends only steps that land in the working list', () => {
    const { db, card, bugs } = cardWithBugs();
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Leak', 'user', { listId: bugs.id });
    addPlanItem(db, card.id, 'Ship');
    expect(stepsAwaitingSend(db, card.id).map((item) => item.text)).toEqual(['Ship']);
    const [crash] = stepsOfList(db, card.id, bugs.id);
    moveStepToList(db, card.id, crash?.id ?? 0, workingListIdOf(db, card.id));
    expect(stepsAwaitingSend(db, card.id).map((item) => item.text)).toEqual(['Ship', 'Crash']);
    setWorkingList(db, card.id, bugs.id);
    expect(stepsAwaitingSend(db, card.id)).toEqual([]);
  });

  it('does not queue a moved step for auto-send once it was started or sent', () => {
    const { db, card, bugs } = cardWithBugs();
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Leak', 'user', { listId: bugs.id });
    const [crash, typo, leak] = stepsOfList(db, card.id, bugs.id);
    startPlanItem(db, card.id, 1, 'only-this', bugs.id);
    markStepsSent(db, card.id, [typo?.id ?? 0]);
    const main = workingListIdOf(db, card.id);
    for (const step of [crash, typo, leak]) moveStepToList(db, card.id, step?.id ?? 0, main);
    expect(stepsAwaitingSend(db, card.id).map((item) => item.text)).toEqual(['Leak']);
  });

  it('shows every list and step in the card view', () => {
    const { db, card, bugs } = cardWithBugs();
    const view = getCardView(db, card.id);
    expect(view.lists.map((list) => list.name)).toEqual(['Main', 'Bugs']);
    expect(view.items.filter((item) => item.listId === bugs.id)).toHaveLength(2);
  });

  it('counts done steps of every list but offers up next only from the working list', () => {
    const { db, card, bugs } = cardWithBugs();
    setPlanItemDone(db, card.id, 1, true, 'user', bugs.id);
    const [summary] = listCardSummaries(db);
    expect(summary).toMatchObject({ doneCount: 1, itemCount: 4 });
    expect(summary?.nextSteps.map((step) => step.text)).toEqual(['Reproduce', 'Patch']);
    expect(summary?.openStepCount).toBe(2);
    setWorkingList(db, card.id, bugs.id);
    expect(listCardSummaries(db)[0]?.nextSteps.map((step) => step.text)).toEqual(['Typo']);
    expect(listCardSummaries(db)[0]?.openStepCount).toBe(1);
  });
});
