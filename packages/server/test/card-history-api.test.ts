import { fullAccess, recordCardEvent } from '@tracker/core';
import type { CardHistoryPage, CardView, Device, DevicePermissions } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { boardBehindRelay, pairDevice, remoteFetch } from './paired-device-harness.ts';

async function cardSeenFromPhone(permissions: DevicePermissions = fullAccess) {
  const paired = await boardBehindRelay();
  const { board } = paired;
  const token = await pairDevice(paired, 'Phone', { permissions });
  const devices = (await board.api('GET', '/api/remote/devices')).body as Device[];
  const deviceId = devices[0]?.id ?? 0;
  const project = await board.api('POST', '/api/projects', { path: '/work/app' });
  const created = await board.api('POST', '/api/cards', {
    projectId: (project.body as { id: number }).id,
    title: 'Fix login',
    items: ['Reproduce'],
  });
  const view = created.body as CardView;
  const cardPath = `/api/cards/${String(view.card.id)}`;
  const fromPhone = async (method: string, path: string, body?: unknown) => {
    const init = { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    return (await remoteFetch(paired.relay, path, token, init)).json();
  };
  const history = async () =>
    (await board.api('GET', `${cardPath}/history`)).body as CardHistoryPage;
  return { board, cardPath, deviceId, view, fromPhone, history };
}

describe('who did what on a card', () => {
  it('signs what a paired device does with that device, named as the board names it now', async () => {
    const { board, cardPath, deviceId, view, fromPhone, history } = await cardSeenFromPhone();
    const author = `device:${String(deviceId)}`;
    const seen = (await fromPhone('POST', `${cardPath}/items`, { text: 'Ship' })) as CardView;
    expect(seen).toMatchObject({ viewedBy: author, deviceNames: { [author]: 'Phone' } });
    expect(seen.items[1]?.addedBy).toBe(author);
    await fromPhone('POST', `${cardPath}/notes`, { body: 'Only on Firefox' });
    await fromPhone('DELETE', `${cardPath}/items/${String(view.items[0]?.id)}`);
    const renamed = await board.api('PUT', `/api/remote/devices/${String(deviceId)}/name`, {
      name: " Anna's Pixel ",
    });
    expect(renamed.body).toMatchObject({ name: "Anna's Pixel" });
    const page = await history();
    expect(page.deviceNames).toEqual({ [author]: "Anna's Pixel" });
    expect(page.events.map(({ by, action, subject }) => `${by} ${action} ${subject}`)).toEqual([
      `${author} deleted step`,
      `${author} added note`,
      `${author} added step`,
      'user added card',
    ]);
    const local = (await board.api('GET', cardPath)).body as CardView;
    expect(local.viewedBy).toBeUndefined();
    expect(local.notes[0]?.author).toBe(author);
  });

  it('refuses a device name that is empty', async () => {
    const { board, deviceId } = await cardSeenFromPhone();
    const path = `/api/remote/devices/${String(deviceId)}/name`;
    expect((await board.api('PUT', path, { name: ' ' })).status).toBe(400);
    expect((await board.api('PUT', '/api/remote/devices/999/name', { name: 'A' })).status).toBe(
      404,
    );
  });

  it('records a new title and a new status of the card', async () => {
    const { board, cardPath, history } = await cardSeenFromPhone();
    await board.api('PATCH', cardPath, { title: 'Fix sign-in', status: 'done' });
    expect((await history()).events.slice(0, 2)).toMatchObject([
      { action: 'moved', subject: 'card', text: 'done', before: 'backlog' },
      { action: 'edited', subject: 'card', text: 'Fix sign-in', before: 'Fix login' },
    ]);
  });

  it('keeps the sessions of a card from a device that does not see them all', async () => {
    const { board, view, fromPhone } = await cardSeenFromPhone({
      access: 'limited',
      sees: 'own',
      selectedSessionIds: [],
      canCreateSessions: true,
      allowedFolders: [],
      sessionLimit: null,
    });
    const own = (await fromPhone('POST', '/api/cards', {
      projectId: view.project.id,
      title: 'From the phone',
    })) as CardView;
    const cardId = own.card.id;
    for (const subject of ['session', 'step'] as const) {
      recordCardEvent(board.seed, cardId, { by: 'user', action: 'deleted', subject, text: 'x' });
    }
    const path = `/api/cards/${String(cardId)}/history`;
    const subjectsOf = ({ events }: CardHistoryPage) => events.map((event) => event.subject);
    expect(subjectsOf((await fromPhone('GET', path)) as CardHistoryPage)).toEqual(['step', 'card']);
    const seenByBoard = (await board.api('GET', path)).body as CardHistoryPage;
    expect(subjectsOf(seenByBoard)).toEqual(['step', 'session', 'card']);
    expect(await fromPhone('GET', `/api/cards/${String(view.card.id)}/history`)).not.toHaveProperty(
      'events',
    );
  });
});
