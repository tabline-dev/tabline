import { describe, expect, it } from 'vitest';
import { listCardSummaries } from '../src/card-view.ts';
import { createCard, updateCard } from '../src/cards.ts';
import { CardNotFound, PlanItemNotFound } from '../src/errors.ts';
import { tokenPath } from '../src/paths.ts';
import { listPlanItems, movePlanItem, positionOfItem } from '../src/plan.ts';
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
    expect(tokenPath('/home/me/.tracker')).toBe('/home/me/.tracker/token');
  });
});
