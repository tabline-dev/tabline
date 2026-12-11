import { describe, expect, it } from 'vitest';
import { startTestServer } from './harness.ts';

interface ListBody {
  readonly id: number;
  readonly name: string;
  readonly position: number;
  readonly working: boolean;
}

interface ViewBody {
  readonly lists: readonly ListBody[];
  readonly items: readonly {
    readonly id: number;
    readonly listId: number;
    readonly position: number;
    readonly text: string;
    readonly done: boolean;
  }[];
}

async function cardWithLists() {
  const server = await startTestServer();
  const project = await server.api('POST', '/api/projects', { path: '/work/app' });
  const projectId = (project.body as { id: number }).id;
  const created = await server.api('POST', '/api/cards', {
    projectId,
    title: 'Fix login',
    items: ['Reproduce', 'Patch'],
  });
  const cardId = (created.body as { card: { id: number } }).card.id;
  const cardPath = `/api/cards/${String(cardId)}`;
  const added = await server.api('POST', `${cardPath}/lists`, { name: 'Bugs' });
  const bugs = (added.body as ViewBody).lists.find((list) => list.name === 'Bugs');
  const view = async () => (await server.api('GET', cardPath)).body as ViewBody;
  return { server, cardPath, bugsId: bugs?.id ?? 0, view };
}

function listNames(view: ViewBody): string[] {
  return view.lists.map((list) => (list.working ? `*${list.name}` : list.name));
}

describe('plan lists over the API', () => {
  it('adds a list after the others and answers with the card view', async () => {
    const { server, cardPath, view } = await cardWithLists();
    const response = await server.api('POST', `${cardPath}/lists`, { name: 'Ideas' });
    expect(response.status).toBe(201);
    expect(listNames(response.body as ViewBody)).toEqual(['*Main', 'Bugs', 'Ideas']);
    expect(listNames(await view())).toEqual(['*Main', 'Bugs', 'Ideas']);
  });

  it('refuses a list without a name or with a name the card has', async () => {
    const { server, cardPath } = await cardWithLists();
    expect((await server.api('POST', `${cardPath}/lists`, { name: ' ' })).status).toBe(400);
    expect(await server.api('POST', `${cardPath}/lists`, { name: 'bugs' })).toEqual({
      status: 409,
      body: { error: 'Card #1 already has a plan list "bugs"' },
    });
  });

  it('renames a list and makes it the working one', async () => {
    const { server, cardPath, bugsId } = await cardWithLists();
    const listPath = `${cardPath}/lists/${String(bugsId)}`;
    await server.api('PATCH', listPath, { name: 'Defects' });
    const response = await server.api('PATCH', listPath, { working: true });
    expect(listNames(response.body as ViewBody)).toEqual(['Main', '*Defects']);
    expect((await server.api('PATCH', listPath, { working: false })).status).toBe(400);
    expect((await server.api('PATCH', listPath, {})).status).toBe(400);
  });

  it('moves a list to another place', async () => {
    const { server, cardPath, bugsId } = await cardWithLists();
    const response = await server.api('POST', `${cardPath}/lists/${String(bugsId)}/move`, {
      to: 1,
    });
    expect(listNames(response.body as ViewBody)).toEqual(['Bugs', '*Main']);
    expect(
      (await server.api('POST', `${cardPath}/lists/${String(bugsId)}/move`, { to: 3 })).status,
    ).toBe(404);
  });

  it('deletes an empty list, refuses one with steps unless asked to delete them too', async () => {
    const { server, cardPath, bugsId, view } = await cardWithLists();
    await server.api('POST', `${cardPath}/items`, { text: 'Crash', listId: bugsId });
    const listPath = `${cardPath}/lists/${String(bugsId)}`;
    expect(await server.api('DELETE', listPath)).toEqual({
      status: 409,
      body: { error: 'Plan list "Bugs" of card #1 still has 1 step' },
    });
    expect((await server.api('DELETE', `${listPath}?withSteps=1`)).status).toBe(200);
    expect(listNames(await view())).toEqual(['*Main']);
    expect((await view()).items.map((item) => item.text)).toEqual(['Reproduce', 'Patch']);
    const mainId = (await view()).lists[0]?.id ?? 0;
    expect((await server.api('DELETE', `${cardPath}/lists/${String(mainId)}`)).status).toBe(409);
  });

  it('answers 404 for a list of another card', async () => {
    const { server, cardPath } = await cardWithLists();
    expect((await server.api('PATCH', `${cardPath}/lists/999`, { name: 'X' })).status).toBe(404);
    expect(
      (await server.api('POST', `${cardPath}/items`, { text: 'Crash', listId: 999 })).status,
    ).toBe(404);
  });
});

describe('steps in plan lists over the API', () => {
  it('adds a step to the list shown and numbers it within that list', async () => {
    const { server, cardPath, bugsId } = await cardWithLists();
    const response = await server.api('POST', `${cardPath}/items`, {
      text: 'Crash',
      listId: bugsId,
    });
    expect((response.body as ViewBody).items.at(-1)).toMatchObject({
      text: 'Crash',
      listId: bugsId,
      position: 1,
    });
  });

  it('checks, renames and moves a step of another list by its id', async () => {
    const { server, cardPath, bugsId, view } = await cardWithLists();
    await server.api('POST', `${cardPath}/items`, { text: 'Crash', listId: bugsId });
    await server.api('POST', `${cardPath}/items`, { text: 'Typo', listId: bugsId });
    const ids = (await view()).items.filter((item) => item.listId === bugsId).map((i) => i.id);
    const [crash, typo] = ids;
    await server.api('PATCH', `${cardPath}/items/${String(crash)}`, {
      text: 'Crash on save',
      done: true,
    });
    await server.api('POST', `${cardPath}/items/${String(typo)}/move`, { before: crash });
    const bugs = (await view()).items.filter((item) => item.listId === bugsId);
    expect(bugs.map((item) => [item.position, item.text, item.done])).toEqual([
      [1, 'Typo', false],
      [2, 'Crash on save', true],
    ]);
    expect((await view()).items.slice(0, 2).map((item) => item.done)).toEqual([false, false]);
  });

  it('moves a step to the end of another list', async () => {
    const { server, cardPath, bugsId, view } = await cardWithLists();
    await server.api('POST', `${cardPath}/items`, { text: 'Crash', listId: bugsId });
    const reproduce = (await view()).items[0]?.id ?? 0;
    const response = await server.api('POST', `${cardPath}/items/${String(reproduce)}/list`, {
      listId: bugsId,
    });
    expect(
      (response.body as ViewBody).items.map((item) => [item.listId === bugsId, item.text]),
    ).toEqual([
      [false, 'Patch'],
      [true, 'Crash'],
      [true, 'Reproduce'],
    ]);
    expect(
      (await server.api('POST', `${cardPath}/items/${String(reproduce)}/list`, { listId: 999 }))
        .status,
    ).toBe(404);
  });

  it('refuses to place a step beside a step of another list', async () => {
    const { server, cardPath, bugsId, view } = await cardWithLists();
    await server.api('POST', `${cardPath}/items`, { text: 'Crash', listId: bugsId });
    const [reproduce, , crash] = (await view()).items.map((item) => item.id);
    expect(
      (await server.api('POST', `${cardPath}/items/${String(crash)}/move`, { after: reproduce }))
        .status,
    ).toBe(404);
  });
});
