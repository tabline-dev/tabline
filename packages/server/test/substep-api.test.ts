import type { CardView } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { startTestServer } from './harness.ts';

async function cardWithSubsteps() {
  const server = await startTestServer();
  const project = await server.api('POST', '/api/projects', { path: '/work/app' });
  const created = await server.api('POST', '/api/cards', {
    projectId: (project.body as { id: number }).id,
    title: 'Fix login',
    items: ['Reproduce', 'Patch'],
  });
  const view = created.body as CardView;
  const cardPath = `/api/cards/${String(view.card.id)}`;
  const stepPath = `${cardPath}/items/${String(view.items[0]?.id)}`;
  const otherStepPath = `${cardPath}/items/${String(view.items[1]?.id)}`;
  for (const text of ['Logs', 'Browser', 'Script']) {
    await server.api('POST', `${stepPath}/substeps`, { text });
  }
  const shown = async () =>
    ((await server.api('GET', cardPath)).body as CardView).items[0]?.substeps ?? [];
  const pathOf = async (text: string) => {
    const substep = (await shown()).find((candidate) => candidate.text === text);
    return `${cardPath}/substeps/${String(substep?.id)}`;
  };
  const texts = async () => (await shown()).map((substep) => substep.text);
  return { server, stepPath, otherStepPath, shown, pathOf, texts };
}

describe('sub-steps over the API', () => {
  it('adds a sub-step once however often the request is repeated', async () => {
    const { server, stepPath, texts } = await cardWithSubsteps();
    const body = { text: 'Video', requestId: 'a'.repeat(32) };
    expect((await server.api('POST', `${stepPath}/substeps`, body)).status).toBe(201);
    await server.api('POST', `${stepPath}/substeps`, body);
    expect(await texts()).toEqual(['Logs', 'Browser', 'Script', 'Video']);
    expect((await server.api('POST', `${stepPath}/substeps`, { text: ' ' })).status).toBe(400);
  });

  it('attaches files to a sub-step and to a step that exist', async () => {
    const { server, stepPath, shown, pathOf } = await cardWithSubsteps();
    const uploaded = async (name: string) => {
      const response = await fetch(
        `${server.url}${stepPath.replace(/items.*/, `attachments?name=${name}`)}`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/octet-stream',
            authorization: `Bearer ${server.token}`,
          },
          body: 'hello',
        },
      );
      return ((await response.json()) as { id: number }).id;
    };
    await server.api('POST', `${stepPath}/substeps`, { attachmentIds: [await uploaded('a.txt')] });
    expect((await shown())[3]).toMatchObject({ text: 'a.txt', attachments: [{ name: 'a.txt' }] });
    await server.api('PATCH', await pathOf('Logs'), { attachmentIds: [await uploaded('b.txt')] });
    expect((await shown())[0]).toMatchObject({ text: 'Logs', attachments: [{ name: 'b.txt' }] });
    const step = await server.api('PATCH', stepPath, { attachmentIds: [await uploaded('c.txt')] });
    expect((step.body as CardView).items[0]?.attachments).toMatchObject([{ name: 'c.txt' }]);
  });

  it('checks and rewords a sub-step', async () => {
    const { server, shown, pathOf } = await cardWithSubsteps();
    const path = await pathOf('Logs');
    await server.api('PATCH', path, { done: true, text: 'Server logs' });
    expect((await shown())[0]).toMatchObject({
      text: 'Server logs',
      done: true,
      doneBy: 'user',
      editedBy: 'user',
    });
    expect((await server.api('PATCH', path, {})).status).toBe(400);
  });

  it('moves a sub-step beside another of its step and not beside one of another', async () => {
    const { server, shown, otherStepPath, pathOf, texts } = await cardWithSubsteps();
    const [logs] = await shown();
    const move = `${await pathOf('Script')}/move`;
    await server.api('POST', move, { before: logs?.id });
    expect(await texts()).toEqual(['Script', 'Logs', 'Browser']);
    const added = await server.api('POST', `${otherStepPath}/substeps`, { text: 'Elsewhere' });
    const elsewhere = (added.body as CardView).items[1]?.substeps[0];
    expect((await server.api('POST', move, { after: elsewhere?.id })).status).toBe(404);
  });

  it('deletes a sub-step and brings it back to its place', async () => {
    const { server, pathOf, texts } = await cardWithSubsteps();
    const path = await pathOf('Logs');
    await server.api('DELETE', path);
    expect(await texts()).toEqual(['Browser', 'Script']);
    expect((await server.api('PATCH', path, { done: true })).status).toBe(404);
    await server.api('POST', `${path}/restore`);
    expect(await texts()).toEqual(['Logs', 'Browser', 'Script']);
  });
});
