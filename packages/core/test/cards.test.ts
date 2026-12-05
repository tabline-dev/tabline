import { describe, expect, it } from 'vitest';
import { cardExists, createCard, deleteEmptyCard, getCard, setCardStatus } from '../src/cards.ts';
import { CardNotEmpty, CardNotFound, PlanItemNotFound } from '../src/errors.ts';
import { addNote } from '../src/notes.ts';
import { addPlanItem, editPlanItem, listPlanItems, setPlanItemDone } from '../src/plan.ts';
import { ensureProject, findProjectByPath } from '../src/projects.ts';
import { recordSession } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

function cardWithPlan(items: readonly string[] = ['Reproduce', 'Patch']) {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, {
    projectId: project.id,
    title: 'Fix login',
    createdBy: 'user',
    items,
  });
  return { db, card };
}

describe('ensureProject', () => {
  it('names a project after the last segment of its path', () => {
    expect(ensureProject(tempDatabase(), '/work/app')).toMatchObject({
      path: '/work/app',
      name: 'app',
    });
  });

  it('returns the same project for the same path', () => {
    const db = tempDatabase();
    expect(ensureProject(db, '/work/app').id).toBe(ensureProject(db, '/work/app').id);
  });

  it('finds nothing for a path it has never seen', () => {
    expect(findProjectByPath(tempDatabase(), '/nowhere')).toBeUndefined();
  });
});

describe('createCard', () => {
  it('starts in backlog with its plan numbered from 1', () => {
    const { db, card } = cardWithPlan();
    expect(card).toMatchObject({
      title: 'Fix login',
      status: 'backlog',
      description: '',
      createdBy: 'user',
    });
    expect(listPlanItems(db, card.id).map((item) => [item.position, item.text, item.done])).toEqual(
      [
        [1, 'Reproduce', false],
        [2, 'Patch', false],
      ],
    );
  });

  it('refuses a project that does not exist', () => {
    expect(() =>
      createCard(tempDatabase(), { projectId: 99, title: 'Orphan', createdBy: 'user' }),
    ).toThrow();
  });
});

describe('cards', () => {
  it('throws CardNotFound for an unknown id', () => {
    expect(() => getCard(tempDatabase(), 7)).toThrow(CardNotFound);
  });

  it('changes status', () => {
    const { db, card } = cardWithPlan();
    expect(setCardStatus(db, card.id, 'done').status).toBe('done');
  });
});

describe('plan items', () => {
  it('appends a new item after the last one', () => {
    const { db, card } = cardWithPlan();
    expect(addPlanItem(db, card.id, 'Write test')).toMatchObject({
      position: 3,
      text: 'Write test',
      done: false,
    });
  });

  it('records who checked an item and clears that on uncheck', () => {
    const { db, card } = cardWithPlan();
    const checked = setPlanItemDone(db, card.id, 1, true, 'session-a');
    expect(checked).toMatchObject({ done: true, doneBy: 'session-a' });
    expect(checked.doneAt).not.toBeNull();
    expect(setPlanItemDone(db, card.id, 1, false, 'session-a')).toMatchObject({
      done: false,
      doneBy: null,
      doneAt: null,
    });
  });

  it('renames an item in place', () => {
    const { db, card } = cardWithPlan();
    expect(editPlanItem(db, card.id, 2, 'Patch the cookie path', 'user')).toMatchObject({
      position: 2,
      text: 'Patch the cookie path',
    });
  });

  it('records who last reworded an item and when', () => {
    const { db, card } = cardWithPlan();
    expect(listPlanItems(db, card.id)[1]).toMatchObject({ editedAt: null, editedBy: null });
    const reworded = editPlanItem(db, card.id, 2, 'Patch the cookie path', 'session-a');
    expect(reworded.editedBy).toBe('session-a');
    expect(reworded.editedAt).not.toBeNull();
    expect(editPlanItem(db, card.id, 2, 'Patch the session cookie', 'user')).toMatchObject({
      editedBy: 'user',
    });
  });

  it('throws PlanItemNotFound for a position the card does not have', () => {
    const { db, card } = cardWithPlan();
    expect(() => setPlanItemDone(db, card.id, 9, true, 'user')).toThrow(PlanItemNotFound);
  });

  it('throws CardNotFound when the card is missing', () => {
    expect(() => addPlanItem(tempDatabase(), 5, 'Anything')).toThrow(CardNotFound);
  });

  it('moves the card updated time forward when the plan changes', () => {
    const { db, card } = cardWithPlan();
    db.prepare("UPDATE card SET updated_at = '2000-01-01T00:00:00.000Z'").run();
    addPlanItem(db, card.id, 'Later');
    expect(getCard(db, card.id).updatedAt > '2000-01-01T00:00:00.000Z').toBe(true);
  });
});

describe('deleteEmptyCard', () => {
  it('deletes a card without steps, notes or sessions', () => {
    const { db, card } = cardWithPlan([]);
    deleteEmptyCard(db, card.id);
    expect(cardExists(db, card.id)).toBe(false);
  });

  it('keeps a card that has a step', () => {
    const { db, card } = cardWithPlan(['Reproduce']);
    expect(() => {
      deleteEmptyCard(db, card.id);
    }).toThrow(CardNotEmpty);
    expect(cardExists(db, card.id)).toBe(true);
  });

  it('keeps a card that has a description', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Spec',
      description: 'Written by hand',
      createdBy: 'user',
    });
    expect(() => {
      deleteEmptyCard(db, card.id);
    }).toThrow(CardNotEmpty);
    expect(cardExists(db, card.id)).toBe(true);
  });

  it('keeps a card that has a note', () => {
    const { db, card } = cardWithPlan([]);
    addNote(db, card.id, 'user', 'Seen on staging');
    expect(() => {
      deleteEmptyCard(db, card.id);
    }).toThrow(CardNotEmpty);
  });

  it('keeps a card that a session works on', () => {
    const { db, card } = cardWithPlan([]);
    recordSession(db, {
      id: 's1',
      projectId: card.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: card.id,
    });
    expect(() => {
      deleteEmptyCard(db, card.id);
    }).toThrow(CardNotEmpty);
  });

  it('throws CardNotFound for a card that does not exist', () => {
    expect(() => {
      deleteEmptyCard(tempDatabase(), 99);
    }).toThrow(CardNotFound);
  });
});
