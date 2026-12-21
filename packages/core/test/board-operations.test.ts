import { describe, expect, it } from 'vitest';
import { listCardSummaries } from '../src/card-view.ts';
import { createCard, updateCard } from '../src/cards.ts';
import { CardNotFound, PlanItemNotFound } from '../src/errors.ts';
import { tokenPath } from '../src/paths.ts';
import { listPlanItems, movePlanItem, positionBeside, positionOfItem } from '../src/plan.ts';
import { ensureProject, listProjects } from '../src/projects.ts';
import { attachSessionToCard, recordSession, setSessionState } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

function cardWithPlan(items: readonly string[]) {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, {
    projectId: project.id,
    title: 'Fix login',
    createdBy: 'user',
    items,
  });
  return { db, project, card };
}

const textsOf = (db: ReturnType<typeof tempDatabase>, cardId: number) =>
  listPlanItems(db, cardId).map((item) => `${String(item.position)}:${item.text}`);

describe('listProjects', () => {
  it('lists every project ordered by name', () => {
    const db = tempDatabase();
    ensureProject(db, '/work/zeta');
    ensureProject(db, '/work/alpha');
    expect(listProjects(db).map((project) => project.name)).toEqual(['alpha', 'zeta']);
  });
});

describe('updateCard', () => {
  it('changes only the fields it is given', () => {
    const { db, card } = cardWithPlan([]);
    const updated = updateCard(db, card.id, { description: 'Users get logged out' });
    expect(updated).toMatchObject({
      title: 'Fix login',
      description: 'Users get logged out',
      status: 'backlog',
    });
  });

  it('moves a card to another status', () => {
    const { db, card } = cardWithPlan([]);
    expect(updateCard(db, card.id, { status: 'done', title: 'Fix login on Safari' })).toMatchObject(
      {
        status: 'done',
        title: 'Fix login on Safari',
      },
    );
  });

  it('refuses a card that does not exist', () => {
    expect(() => updateCard(tempDatabase(), 42, { title: 'x' })).toThrow(CardNotFound);
  });
});

describe('movePlanItem', () => {
  it('moves an item down and shifts the ones in between up', () => {
    const { db, card } = cardWithPlan(['a', 'b', 'c', 'd']);
    movePlanItem(db, card.id, 1, 3);
    expect(textsOf(db, card.id)).toEqual(['1:b', '2:c', '3:a', '4:d']);
  });

  it('moves an item up and shifts the ones in between down', () => {
    const { db, card } = cardWithPlan(['a', 'b', 'c', 'd']);
    movePlanItem(db, card.id, 4, 2);
    expect(textsOf(db, card.id)).toEqual(['1:a', '2:d', '3:b', '4:c']);
  });

  it('returns the plan in its new order', () => {
    const { db, card } = cardWithPlan(['a', 'b']);
    expect(movePlanItem(db, card.id, 2, 1).map((item) => item.text)).toEqual(['b', 'a']);
  });

  it('refuses positions outside the plan and leaves it unchanged', () => {
    const { db, card } = cardWithPlan(['a', 'b']);
    expect(() => movePlanItem(db, card.id, 1, 3)).toThrow(PlanItemNotFound);
    expect(() => movePlanItem(db, card.id, 0, 1)).toThrow(PlanItemNotFound);
    expect(textsOf(db, card.id)).toEqual(['1:a', '2:b']);
  });
});

describe('positionOfItem', () => {
  it('follows an item to its new position after a move', () => {
    const { db, card } = cardWithPlan(['a', 'b', 'c']);
    const [first] = listPlanItems(db, card.id);
    movePlanItem(db, card.id, 1, 3);
    expect(positionOfItem(db, card.id, first?.id ?? 0)).toBe(3);
  });

  it('throws PlanItemNotFound for an id that belongs to another card', () => {
    const { db, card } = cardWithPlan(['a']);
    const other = createCard(db, {
      projectId: card.projectId,
      title: 'Other',
      createdBy: 'user',
      items: ['x'],
    });
    const [foreign] = listPlanItems(db, other.id);
    expect(() => positionOfItem(db, card.id, foreign?.id ?? 0)).toThrow(PlanItemNotFound);
  });
});

describe('card summaries', () => {
  it('carry no session for a card nobody worked on', () => {
    const { db } = cardWithPlan([]);
    expect(listCardSummaries(db)[0]?.latestSession).toBeNull();
  });

  it('carry the most recently started session of the card', () => {
    const { db, project, card } = cardWithPlan([]);
    for (const id of ['first', 'second']) {
      recordSession(db, {
        id,
        projectId: project.id,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint: null,
      });
      attachSessionToCard(db, id, card.id);
    }
    setSessionState(db, 'second', 'working');
    expect(listCardSummaries(db)[0]?.latestSession).toMatchObject({
      id: 'second',
      state: 'working',
    });
  });
});

describe('tokenPath', () => {
  it('keeps the token next to the database', () => {
    expect(tokenPath('/home/me/.tabline')).toBe('/home/me/.tabline/token');
  });
});

describe('positionBeside', () => {
  const idsOf = (db: ReturnType<typeof tempDatabase>, cardId: number) =>
    listPlanItems(db, cardId).map((item) => item.id);

  it.each([
    ['moving down, before', 0, 'before', 2, ['b', 'a', 'c', 'd']],
    ['moving down, after', 0, 'after', 2, ['b', 'c', 'a', 'd']],
    ['moving up, before', 3, 'before', 1, ['a', 'd', 'b', 'c']],
    ['moving up, after', 3, 'after', 1, ['a', 'b', 'd', 'c']],
    ['to the very end', 0, 'after', 3, ['b', 'c', 'd', 'a']],
    ['to the very start', 3, 'before', 0, ['d', 'a', 'b', 'c']],
  ] as const)('puts the item %s the anchor', (_name, itemIndex, side, anchorIndex, expected) => {
    const { db, card } = cardWithPlan(['a', 'b', 'c', 'd']);
    const ids = idsOf(db, card.id);
    const itemId = ids[itemIndex] ?? 0;
    const anchorId = ids[anchorIndex] ?? 0;
    const to = positionBeside(db, card.id, itemId, anchorId, side);
    movePlanItem(db, card.id, positionOfItem(db, card.id, itemId), to);
    expect(listPlanItems(db, card.id).map((item) => item.text)).toEqual(expected);
  });

  it('keeps the item in place when it is placed beside itself', () => {
    const { db, card } = cardWithPlan(['a', 'b']);
    const [first] = idsOf(db, card.id);
    expect(positionBeside(db, card.id, first ?? 0, first ?? 0, 'after')).toBe(1);
  });

  it('refuses an anchor that is not on the card', () => {
    const { db, card } = cardWithPlan(['a', 'b']);
    const [first] = idsOf(db, card.id);
    expect(() => positionBeside(db, card.id, first ?? 0, 999, 'before')).toThrow(PlanItemNotFound);
  });
});
