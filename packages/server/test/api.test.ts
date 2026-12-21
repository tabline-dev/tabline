import { type CardView, schemaVersion } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { startTestServer, type TestServer } from './harness.ts';

interface CardViewBody {
  readonly card: { readonly id: number; readonly title: string; readonly status: string };
  readonly items: readonly {
    readonly id: number;
    readonly text: string;
    readonly done: boolean;
    readonly doneBy: string | null;
  }[];
  readonly notes: readonly {
    readonly id: number;
    readonly author: string;
    readonly body: string;
  }[];
}

async function withCard(items: readonly string[] = ['Reproduce', 'Patch', 'Test']) {
  const server = await startTestServer();
  const project = await server.api('POST', '/api/projects', { path: '/work/app' });
  const projectId = (project.body as { id: number }).id;
  const created = await server.api('POST', '/api/cards', { projectId, title: 'Fix login', items });
  return { server, projectId, cardId: (created.body as CardViewBody).card.id };
}

async function itemIds(server: TestServer, cardId: number): Promise<number[]> {
  const response = await server.api('GET', `/api/cards/${String(cardId)}`);
  return (response.body as CardViewBody).items.map((item) => item.id);
}

const viewOf = (response: { body: unknown }) => response.body as CardViewBody;

describe('projects', () => {
  it('adds a project by its absolute path and lists it', async () => {
    const server = await startTestServer();
    expect(await server.api('POST', '/api/projects', { path: '/work/app' })).toMatchObject({
      status: 201,
      body: { path: '/work/app', name: 'app' },
    });
    expect((await server.api('GET', '/api/projects')).body).toMatchObject([{ name: 'app' }]);
  });

  it('refuses a relative path', async () => {
    const server = await startTestServer();
    expect(await server.api('POST', '/api/projects', { path: 'work/app' })).toEqual({
      status: 400,
      body: { error: 'path must be an absolute path' },
    });
  });
});

describe('a database upgraded by a newer tabline while the board runs', () => {
  it('answers every API call with the message to restart or update tabline', async () => {
    const server = await startTestServer();
    server.seed.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    expect(await server.api('GET', '/api/cards')).toEqual({
      status: 503,
      body: {
        error:
          'The database is newer than this Tabline; restart tabline board or run tabline update',
        reason: 'database-newer',
      },
    });
  });
});

describe('project paths tmux cannot pass', () => {
  it('refuses a path ending in a backslash and a semicolon', async () => {
    const server = await startTestServer();
    expect(await server.api('POST', '/api/projects', { path: '/work/app\\;' })).toEqual({
      status: 400,
      body: { error: 'path cannot end in \\;' },
    });
  });
});

describe('project paths with control characters', () => {
  it('refuses a path containing a control character', async () => {
    const server = await startTestServer();
    for (const path of ['/work/a\nb', '/work/a\u0000b', '/work/a\u001bb', '/work/a\u007fb']) {
      expect(await server.api('POST', '/api/projects', { path })).toEqual({
        status: 400,
        body: { error: 'path must not contain control characters' },
      });
    }
  });
});

describe('cards', () => {
  it('deletes a card that has nothing on it', async () => {
    const { server, cardId } = await withCard([]);
    expect(await server.api('DELETE', `/api/cards/${String(cardId)}`)).toEqual({
      status: 200,
      body: { deleted: cardId },
    });
    expect((await server.api('GET', `/api/cards/${String(cardId)}`)).status).toBe(404);
  });

  it('refuses to delete a card that has steps', async () => {
    const { server, cardId } = await withCard(['Reproduce']);
    expect(await server.api('DELETE', `/api/cards/${String(cardId)}`)).toEqual({
      status: 409,
      body: { error: `Card #${String(cardId)} is not empty, so it was kept` },
    });
  });

  it('creates a card made by the user with its plan', async () => {
    const { server, cardId } = await withCard();
    const view = viewOf(await server.api('GET', `/api/cards/${String(cardId)}`));
    expect(view.card).toMatchObject({ title: 'Fix login', status: 'backlog', createdBy: 'user' });
    expect(view.items.map((item) => item.text)).toEqual(['Reproduce', 'Patch', 'Test']);
  });

  it('lists card summaries, optionally for one project', async () => {
    const { server, projectId } = await withCard();
    const other = await server.api('POST', '/api/projects', { path: '/work/other' });
    const otherId = (other.body as { id: number }).id;
    await server.api('POST', '/api/cards', { projectId: otherId, title: 'Elsewhere' });
    expect((await server.api('GET', '/api/cards')).body).toHaveLength(2);
    expect(
      (await server.api('GET', `/api/cards?projectId=${String(projectId)}`)).body,
    ).toMatchObject([
      {
        card: { title: 'Fix login' },
        projectName: 'app',
        doneCount: 0,
        itemCount: 3,
        latestSession: null,
        currentSession: null,
      },
    ]);
  });

  it('refuses a card for a project that does not exist', async () => {
    const server = await startTestServer();
    expect(await server.api('POST', '/api/cards', { projectId: 99, title: 'x' })).toEqual({
      status: 404,
      body: { error: 'Project 99 does not exist' },
    });
  });

  it('refuses a card without a title', async () => {
    const server = await startTestServer();
    const project = await server.api('POST', '/api/projects', { path: '/work/app' });
    const projectId = (project.body as { id: number }).id;
    expect(await server.api('POST', '/api/cards', { projectId, title: '  ' })).toEqual({
      status: 400,
      body: { error: 'title must be a non-empty string' },
    });
  });

  it('edits the title, description and status', async () => {
    const { server, cardId } = await withCard();
    const response = await server.api('PATCH', `/api/cards/${String(cardId)}`, {
      title: 'Fix login on Safari',
      status: 'in_progress',
    });
    expect(viewOf(response).card).toMatchObject({
      title: 'Fix login on Safari',
      status: 'in_progress',
    });
  });

  it('refuses an unknown status', async () => {
    const { server, cardId } = await withCard();
    expect(await server.api('PATCH', `/api/cards/${String(cardId)}`, { status: 'later' })).toEqual({
      status: 400,
      body: { error: 'status must be one of backlog, in_progress, done' },
    });
  });

  it('refuses an edit that changes nothing', async () => {
    const { server, cardId } = await withCard();
    expect((await server.api('PATCH', `/api/cards/${String(cardId)}`, {})).status).toBe(400);
  });

  it('answers 404 for a card that does not exist', async () => {
    const server = await startTestServer();
    expect(await server.api('GET', '/api/cards/42')).toEqual({
      status: 404,
      body: { error: 'Card #42 does not exist' },
    });
  });
});

describe('plan', () => {
  it('adds a step at the end', async () => {
    const { server, cardId } = await withCard();
    const view = viewOf(
      await server.api('POST', `/api/cards/${String(cardId)}/items`, { text: 'Ship' }),
    );
    expect(view.items.map((item) => item.text)).toEqual(['Reproduce', 'Patch', 'Test', 'Ship']);
  });

  it('checks a step as the user', async () => {
    const { server, cardId } = await withCard();
    const [, patch] = await itemIds(server, cardId);
    const view = viewOf(
      await server.api('PATCH', `/api/cards/${String(cardId)}/items/${String(patch)}`, {
        done: true,
      }),
    );
    expect(view.items[1]).toMatchObject({ done: true, doneBy: 'user' });
  });

  it('renames and unchecks a step in one request', async () => {
    const { server, cardId } = await withCard();
    const [reproduce] = await itemIds(server, cardId);
    const path = `/api/cards/${String(cardId)}/items/${String(reproduce)}`;
    await server.api('PATCH', path, { done: true });
    const view = viewOf(
      await server.api('PATCH', path, {
        text: 'Reproduce on Safari',
        done: false,
      }),
    );
    expect(view.items[0]).toMatchObject({
      text: 'Reproduce on Safari',
      done: false,
      doneBy: null,
      editedBy: 'user',
    });
  });

  it('remembers which done steps the board has not shown until it says they were', async () => {
    const { server, cardId } = await withCard();
    const [first] = await itemIds(server, cardId);
    const cardPath = `/api/cards/${String(cardId)}`;
    const unseen = async () => {
      const view = (await server.api('GET', cardPath)).body as CardView;
      return view.items.filter((item) => item.doneUnseen).map((item) => item.id);
    };
    await server.api('PATCH', `${cardPath}/items/${String(first)}`, { done: true });
    expect(await unseen()).toEqual([first]);
    await server.api('POST', `${cardPath}/items/seen`, { itemIds: [first] });
    await server.api('PATCH', `${cardPath}/items/${String(first)}`, { done: true });
    expect(await unseen()).toEqual([]);
    await server.api('PATCH', `${cardPath}/items/${String(first)}`, { done: false });
    await server.api('PATCH', `${cardPath}/items/${String(first)}`, { done: true });
    expect(await unseen()).toEqual([first]);
    await server.api('PATCH', `${cardPath}/items/${String(first)}`, { status: 'waiting' });
    expect(await unseen()).toEqual([]);
  });

  it('sets the status of a step the user picks', async () => {
    const { server, cardId } = await withCard();
    const [, patch] = await itemIds(server, cardId);
    const path = `/api/cards/${String(cardId)}/items/${String(patch)}`;
    const statusOf = async (status: string) =>
      viewOf(await server.api('PATCH', path, { status })).items[1];
    expect(await statusOf('in-progress')).toMatchObject({
      startedAt: expect.any(String) as unknown,
    });
    expect(await statusOf('paused')).toMatchObject({ pausedAt: expect.any(String) as unknown });
    expect(await statusOf('done')).toMatchObject({ done: true, doneBy: 'user', pausedAt: null });
    expect(await statusOf('waiting')).toMatchObject({
      done: false,
      startedAt: null,
      pausedAt: null,
    });
  });

  it('refuses a status the user cannot set, and a status together with done', async () => {
    const { server, cardId } = await withCard();
    const [reproduce] = await itemIds(server, cardId);
    const path = `/api/cards/${String(cardId)}/items/${String(reproduce)}`;
    expect(await server.api('PATCH', path, { status: 'needs-you' })).toEqual({
      status: 400,
      body: { error: 'status must be one of waiting, in-progress, paused, done' },
    });
    expect((await server.api('PATCH', path, { status: 'done', done: false })).status).toBe(400);
  });

  it('refuses to pause a done step', async () => {
    const { server, cardId } = await withCard();
    const [reproduce] = await itemIds(server, cardId);
    const path = `/api/cards/${String(cardId)}/items/${String(reproduce)}`;
    await server.api('PATCH', path, { done: true });
    expect(await server.api('PATCH', path, { status: 'paused' })).toEqual({
      status: 400,
      body: { error: `Step 1 of card #${String(cardId)} is done, so it cannot be paused` },
    });
  });

  it('moves a step', async () => {
    const { server, cardId } = await withCard();
    const [, , test] = await itemIds(server, cardId);
    const view = viewOf(
      await server.api('POST', `/api/cards/${String(cardId)}/items/${String(test)}/move`, {
        to: 1,
      }),
    );
    expect(view.items.map((item) => item.text)).toEqual(['Test', 'Reproduce', 'Patch']);
  });

  it.each([
    ['before', 2, 0, ['Test', 'Reproduce', 'Patch']],
    ['after', 0, 1, ['Patch', 'Reproduce', 'Test']],
    ['after', 0, 2, ['Patch', 'Test', 'Reproduce']],
    ['before', 0, 2, ['Patch', 'Reproduce', 'Test']],
  ] as const)(
    'moves a step %s another step named by id',
    async (side, itemIndex, anchorIndex, expected) => {
      const { server, cardId } = await withCard();
      const ids = await itemIds(server, cardId);
      const view = viewOf(
        await server.api(
          'POST',
          `/api/cards/${String(cardId)}/items/${String(ids[itemIndex])}/move`,
          { [side]: ids[anchorIndex] },
        ),
      );
      expect(view.items.map((item) => item.text)).toEqual(expected);
    },
  );

  it('keeps the dragged step beside its anchor after another tab reordered the plan', async () => {
    const { server, cardId } = await withCard();
    const [reproduce, patch, test] = await itemIds(server, cardId);
    await server.api('POST', `/api/cards/${String(cardId)}/items/${String(test)}/move`, { to: 1 });
    const view = viewOf(
      await server.api('POST', `/api/cards/${String(cardId)}/items/${String(reproduce)}/move`, {
        after: patch,
      }),
    );
    expect(view.items.map((item) => item.text)).toEqual(['Test', 'Patch', 'Reproduce']);
  });

  it.each(['before', 'after'])('answers 400 when %s names the moved step itself', async (side) => {
    const { server, cardId } = await withCard();
    const [first] = await itemIds(server, cardId);
    const response = await server.api(
      'POST',
      `/api/cards/${String(cardId)}/items/${String(first)}/move`,
      { [side]: first },
    );
    expect(response.status).toBe(400);
  });

  it('answers 404 when the anchor step is not on the card', async () => {
    const { server, cardId } = await withCard();
    const [first] = await itemIds(server, cardId);
    expect(
      (
        await server.api('POST', `/api/cards/${String(cardId)}/items/${String(first)}/move`, {
          before: 999,
        })
      ).status,
    ).toBe(404);
  });

  it.each([{}, { to: 1, before: 2 }, { before: 'x' }, { after: 0 }])(
    'answers 400 for the move body %j',
    async (body) => {
      const { server, cardId } = await withCard();
      const [first] = await itemIds(server, cardId);
      expect(
        (await server.api('POST', `/api/cards/${String(cardId)}/items/${String(first)}/move`, body))
          .status,
      ).toBe(400);
    },
  );

  it('keeps addressing a step by id after the plan was reordered', async () => {
    const { server, cardId } = await withCard();
    const [reproduce, , test] = await itemIds(server, cardId);
    await server.api('POST', `/api/cards/${String(cardId)}/items/${String(test)}/move`, { to: 1 });
    const view = viewOf(
      await server.api('PATCH', `/api/cards/${String(cardId)}/items/${String(reproduce)}`, {
        done: true,
      }),
    );
    expect(view.items.filter((item) => item.done).map((item) => item.text)).toEqual(['Reproduce']);
  });

  it('answers 404 when moving a step by an id the card does not have', async () => {
    const { server, cardId } = await withCard();
    expect(
      (await server.api('POST', `/api/cards/${String(cardId)}/items/999/move`, { to: 1 })).status,
    ).toBe(404);
  });

  it('answers 404 for a step that does not exist', async () => {
    const { server, cardId } = await withCard();
    expect(
      (await server.api('PATCH', `/api/cards/${String(cardId)}/items/9`, { done: true })).status,
    ).toBe(404);
  });
});

describe('deleting a step', () => {
  it('drops the step from the card and puts it back in place on restore', async () => {
    const { server, cardId } = await withCard();
    const [, patch] = await itemIds(server, cardId);
    const path = `/api/cards/${String(cardId)}/items/${String(patch)}`;
    const deleted = await server.api('DELETE', path);
    expect(deleted.status).toBe(200);
    expect(viewOf(deleted).items.map((item) => item.text)).toEqual(['Reproduce', 'Test']);
    const restored = await server.api('POST', `${path}/restore`);
    expect(restored.status).toBe(200);
    expect(viewOf(restored).items.map((item) => item.text)).toEqual(['Reproduce', 'Patch', 'Test']);
  });

  it('answers 404 for a step that is already deleted', async () => {
    const { server, cardId } = await withCard();
    const [first] = await itemIds(server, cardId);
    const path = `/api/cards/${String(cardId)}/items/${String(first)}`;
    await server.api('DELETE', path);
    expect((await server.api('DELETE', path)).status).toBe(404);
  });

  it('answers 404 when restoring a step the card never had', async () => {
    const { server, cardId } = await withCard();
    expect(
      (await server.api('POST', `/api/cards/${String(cardId)}/items/999/restore`)).status,
    ).toBe(404);
  });
});

describe('notes', () => {
  it('adds a note signed by the user', async () => {
    const { server, cardId } = await withCard();
    const view = viewOf(
      await server.api('POST', `/api/cards/${String(cardId)}/notes`, { body: 'Seen on iOS too' }),
    );
    expect(view.notes).toMatchObject([{ author: 'user', body: 'Seen on iOS too' }]);
  });

  it('deletes a note and restores it', async () => {
    const { server, cardId } = await withCard();
    const added = viewOf(
      await server.api('POST', `/api/cards/${String(cardId)}/notes`, { body: 'Seen on iOS too' }),
    );
    const noteId = added.notes[0]?.id ?? 0;
    const path = `/api/cards/${String(cardId)}/notes/${String(noteId)}`;
    expect(viewOf(await server.api('DELETE', path)).notes).toEqual([]);
    expect(viewOf(await server.api('POST', `${path}/restore`)).notes).toMatchObject([
      { body: 'Seen on iOS too' },
    ]);
  });

  it('answers 404 for a note the card does not have', async () => {
    const { server, cardId } = await withCard();
    expect((await server.api('DELETE', `/api/cards/${String(cardId)}/notes/7`)).status).toBe(404);
  });
});

describe('bad requests', () => {
  it('refuses a body that is not JSON', async () => {
    const server: TestServer = await startTestServer();
    const response = await fetch(`${server.url}/api/projects`, {
      method: 'POST',
      headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' },
      body: '{',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Request body is not valid JSON' });
  });
});

describe('validation failures', () => {
  it.each([
    ['a number', [1]],
    ['a blank string', ['  ']],
    ['null', [null]],
  ])('refuses a plan item that is %s', async (_name, items) => {
    const server = await startTestServer();
    const project = await server.api('POST', '/api/projects', { path: '/work/app' });
    const projectId = (project.body as { id: number }).id;
    expect(await server.api('POST', '/api/cards', { projectId, title: 'x', items })).toEqual({
      status: 400,
      body: { error: 'items must be a list of non-empty strings' },
    });
    expect((await server.api('GET', '/api/cards')).body).toEqual([]);
  });

  it('refuses a project filter that is not a number', async () => {
    const server = await startTestServer();
    expect(await server.api('GET', '/api/cards?projectId=abc')).toEqual({
      status: 400,
      body: { error: 'projectId must be a positive integer' },
    });
  });

  it.each([
    ['zero', 0],
    ['a fraction', 1.5],
    ['a string', '2'],
    ['negative', -1],
  ])('refuses to move a step to %s', async (_name, to) => {
    const { server, cardId } = await withCard();
    const [first] = await itemIds(server, cardId);
    expect(
      (await server.api('POST', `/api/cards/${String(cardId)}/items/${String(first)}/move`, { to }))
        .status,
    ).toBe(400);
  });

  it('refuses to move a step beyond the end of the plan and leaves the order alone', async () => {
    const { server, cardId } = await withCard();
    const before = await itemIds(server, cardId);
    const response = await server.api(
      'POST',
      `/api/cards/${String(cardId)}/items/${String(before[0])}/move`,
      { to: 4 },
    );
    expect(response.status).toBe(404);
    expect(await itemIds(server, cardId)).toEqual(before);
  });

  it('refuses an empty note', async () => {
    const { server, cardId } = await withCard();
    expect(await server.api('POST', `/api/cards/${String(cardId)}/notes`, { body: '' })).toEqual({
      status: 400,
      body: { error: 'body must be a non-empty string' },
    });
  });

  it.each([
    [{ text: 5 }, 'text must be a non-empty string'],
    [{ text: '  ' }, 'text must be a non-empty string'],
    [{ done: 'yes' }, 'done must be true or false'],
  ])('refuses to edit a step with %j', async (change, message) => {
    const { server, cardId } = await withCard();
    const [first] = await itemIds(server, cardId);
    expect(
      await server.api('PATCH', `/api/cards/${String(cardId)}/items/${String(first)}`, change),
    ).toEqual({ status: 400, body: { error: message } });
  });

  it('ignores fields it does not know', async () => {
    const { server, cardId } = await withCard();
    const response = await server.api('PATCH', `/api/cards/${String(cardId)}`, {
      title: 'Renamed',
      colour: 'red',
    });
    expect(response.status).toBe(200);
    expect(viewOf(response).card.title).toBe('Renamed');
  });

  it.each([
    ['past the safe integers', 2 ** 53],
    ['a fraction', 1.5],
  ])('refuses a project id that is %s', async (_name, projectId) => {
    const server = await startTestServer();
    expect((await server.api('POST', '/api/cards', { projectId, title: 'x' })).status).toBe(400);
  });

  it('answers 404 for ids too long to be safe integers', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', '/api/cards/9007199254740993')).status).toBe(404);
    expect((await server.api('GET', '/api/cards/1/items/9007199254740993/move')).status).toBe(404);
  });

  it('refuses a project filter past the safe integers', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', '/api/cards?projectId=9007199254740993')).status).toBe(400);
  });
});
