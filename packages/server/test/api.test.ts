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
  readonly notes: readonly { readonly author: string; readonly body: string }[];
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
    expect(view.items[0]).toMatchObject({ text: 'Reproduce on Safari', done: false, doneBy: null });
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

describe('notes', () => {
  it('adds a note signed by the user', async () => {
    const { server, cardId } = await withCard();
    const view = viewOf(
      await server.api('POST', `/api/cards/${String(cardId)}/notes`, { body: 'Seen on iOS too' }),
    );
    expect(view.notes).toMatchObject([{ author: 'user', body: 'Seen on iOS too' }]);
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
