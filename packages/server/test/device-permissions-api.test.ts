import { mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import {
  addNote,
  addPlanItem,
  createCard,
  ensureProject,
  recordPendingAttachment,
  recordSession,
} from '@tracker/core';
import type {
  AccessView,
  CardSummary,
  Device,
  DevicePermissions,
  Project,
  SessionSummary,
} from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { apiRoutes } from '../src/api.ts';
import { launchSession, tmuxAvailable } from '../src/tmux.ts';
import type { TestServerOptions } from './harness.ts';
import {
  boardBehindRelay,
  claim,
  openSocket,
  type PairedBoard,
  pairDevice,
  pairingLink,
  refusalStatus,
  remoteFetch,
  socketUrl,
} from './paired-device-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux } from './tmux-harness.ts';

const hiddenSession = '11111111-1111-4111-8111-111111111111';
const ownSession = '22222222-2222-4222-8222-222222222222';
const chosenSession = '33333333-3333-4333-8333-333333333333';

interface Folders {
  readonly root: string;
  readonly work: string;
  readonly elsewhere: string;
}

function folders(): Folders {
  const root = realpathSync(tempFolder('trk-reach-'));
  const work = join(root, 'work');
  const elsewhere = join(root, 'elsewhere');
  mkdirSync(join(work, 'app'), { recursive: true });
  mkdirSync(elsewhere);
  return { root, work, elsewhere };
}

function limited(overrides: Partial<DevicePermissions> = {}): DevicePermissions {
  return {
    access: 'limited',
    sees: 'own',
    selectedSessionIds: [],
    canCreateSessions: true,
    allowedFolders: [],
    sessionLimit: null,
    ...overrides,
  };
}

interface LimitedBoard extends PairedBoard {
  readonly token: string;
  readonly deviceId: number;
  readonly call: (method: string, path: string, body?: unknown) => Promise<Response>;
}

async function boardWithLimitedDevice(
  permissions: DevicePermissions,
  options: TestServerOptions = {},
): Promise<LimitedBoard> {
  const paired = await boardBehindRelay(options);
  const token = await pairDevice(paired, 'Guest phone', { permissions });
  const devices = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
  const deviceId = devices.find((device) => device.name === 'Guest phone')?.id ?? 0;
  return {
    ...paired,
    token,
    deviceId,
    call: (method, path, body) =>
      remoteFetch(paired.relay, path, token, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
  };
}

async function jsonOf<T>(response: Response): Promise<T> {
  expect(response.status).toBe(200);
  return (await response.json()) as T;
}

async function ownCardOf(guest: LimitedBoard, folder: string): Promise<number> {
  const added = await guest.call('POST', '/api/projects', { path: folder });
  expect(added.status).toBe(201);
  const project = (await added.json()) as Project;
  const created = await guest.call('POST', '/api/cards', {
    projectId: project.id,
    title: 'Guest work',
  });
  expect(created.status).toBe(201);
  return ((await created.json()) as { card: { id: number } }).card.id;
}

function seedSession(
  guest: LimitedBoard,
  id: string,
  cardId: number | null,
  folder: string,
  tmuxTarget: string | null = null,
): void {
  recordSession(guest.board.seed, {
    id,
    projectId: ensureProject(guest.board.seed, folder).id,
    tmuxTarget,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
  });
}

interface HiddenWork {
  readonly cardId: number;
  readonly itemId: number;
  readonly noteId: number;
  readonly attachmentId: number;
}

function seedHiddenWork(guest: LimitedBoard, folder: string): HiddenWork {
  const { seed } = guest.board;
  const cardId = createCard(seed, {
    projectId: ensureProject(seed, folder).id,
    title: 'Owner secret plan',
    createdBy: 'user',
  }).id;
  const itemId = addPlanItem(seed, cardId, 'Owner secret step').id;
  const noteId = addNote(seed, cardId, 'user', 'Owner secret note').id;
  const attachmentId = recordPendingAttachment(seed, {
    cardId,
    name: 'secret.txt',
    mime: 'text/plain',
    size: 1,
    storedName: 'secret.txt',
    createdBy: 'user',
  }).id;
  seedSession(guest, hiddenSession, cardId, folder);
  return { cardId, itemId, noteId, attachmentId };
}

function cardRoutes(cardId: number, itemId: number, noteId: number): [string, string, unknown?][] {
  const card = `/api/cards/${String(cardId)}`;
  const item = `${card}/items/${String(itemId)}`;
  const note = `${card}/notes/${String(noteId)}`;
  return [
    ['GET', card],
    ['PATCH', card, { title: 'Taken' }],
    ['DELETE', card],
    ['POST', `${card}/items`, { text: 'Injected' }],
    ['PATCH', item, { text: 'Changed' }],
    ['POST', `${item}/move`, { to: 1 }],
    ['DELETE', item],
    ['POST', `${item}/restore`],
    ['POST', `${item}/question`, { question: 'What?' }],
    ['POST', `${card}/send`, {}],
    ['POST', `${card}/refresh-plan`],
    ['POST', `${card}/notes`, { body: 'Injected' }],
    ['DELETE', note],
    ['POST', `${note}/restore`],
    ['POST', `${card}/sessions`, {}],
    ['POST', `${card}/attachments?name=x.txt`],
  ];
}

function sessionRoutes(sessionId: string): [string, string, unknown?][] {
  const session = `/api/sessions/${sessionId}`;
  return [
    ['POST', `${session}/pause`],
    ['POST', `${session}/unpause`],
    ['POST', `${session}/card`],
    ['POST', `${session}/move`],
    ['GET', `${session}/copies`],
    ['POST', `${session}/keep`],
    ['GET', `${session}/process`],
    ['PUT', `${session}/icon`, { icon: null }],
    ['PUT', `${session}/claude-args`, { claudeArgs: [] }],
    ['POST', `${session}/end`],
    ['POST', `${session}/continue`],
    ['POST', `${session}/questions/1/answer`, { answers: {} }],
    ['POST', `${session}/questions/1/release`],
  ];
}

function ownerOnlyRoutes(sessionId: string): [string, string, unknown?][] {
  const session = `/api/sessions/${sessionId}`;
  return [
    ['GET', '/api/space-folder?path=/'],
    ['POST', '/api/spaces', { name: 'Mine', folders: ['/'] }],
    ['PATCH', '/api/spaces/1', { name: 'Mine' }],
    ['DELETE', '/api/spaces/1'],
    ['GET', '/api/remote'],
    ['GET', '/api/account'],
    ['GET', '/api/telegram'],
    ['GET', '/api/telegram/instructions'],
    ['PUT', '/api/telegram/instructions', { instructions: 'x' }],
    ['GET', '/api/telegram/profile'],
    ['PUT', '/api/telegram/profile', { name: 'x' }],
    ['GET', '/api/telegram/profile/avatar'],
    ['DELETE', '/api/telegram/profile/avatar'],
    ['GET', `${session}/telegram`],
    ['PUT', `${session}/telegram/instructions`, { instructions: 'x' }],
    ['POST', `${session}/telegram/connect`],
    ['POST', `${session}/telegram/disconnect`],
    ['POST', `${session}/resume`],
    ['GET', '/api/sessions?scope=machine'],
  ];
}

describe('pairing a device with a permission profile', () => {
  it('gives the claimed device the profile bound to the code and the name chosen on the board', async () => {
    const paired = await boardBehindRelay();
    const permissions = limited({ sessionLimit: 2 });
    const { code } = await pairingLink(paired.board, { name: 'Anna', permissions });
    const response = await fetch(`${paired.relay.url}/api/remote/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, name: 'Her phone', permissions: { access: 'full' } }),
    });
    expect(response.status).toBe(200);
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    expect(devices).toEqual([expect.objectContaining({ name: 'Anna', permissions })]);
  });

  it('keeps the name the device gives when the board chose none, with full access', async () => {
    const paired = await boardBehindRelay();
    const { code } = await pairingLink(paired.board, {});
    expect((await claim(paired.relay, code, 'Pixel')).status).toBe(200);
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    expect(devices).toEqual([
      expect.objectContaining({
        name: 'Pixel',
        permissions: expect.objectContaining({ access: 'full' }) as unknown,
      }),
    ]);
  });

  it('refuses a profile with an allowed folder that does not exist', async () => {
    const paired = await boardBehindRelay();
    const { status } = await paired.board.api('POST', '/api/remote/pairing', {
      permissions: limited({ allowedFolders: ['/nonexistent/trk-folder'] }),
    });
    expect(status).toBe(400);
  });

  it('tells each requester its own access', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    expect(await jsonOf<AccessView>(await guest.call('GET', '/api/access'))).toEqual({
      viewer: 'remote',
      permissions: limited({ allowedFolders: [where.work] }),
    });
    expect((await guest.board.api('GET', '/api/access')).body).toMatchObject({
      viewer: 'local',
      permissions: { access: 'full' },
    });
  });
});

describe('a limited device and the sessions it may not see', () => {
  it('refuses every card, step, note, attachment and session route of a hidden session as not found, leaking nothing', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited());
    const hidden = seedHiddenWork(guest, where.elsewhere);
    const refused = [
      ...cardRoutes(hidden.cardId, hidden.itemId, hidden.noteId),
      ['GET', `/api/attachments/${String(hidden.attachmentId)}`] as [string, string],
      ...sessionRoutes(hiddenSession),
    ];
    for (const [method, path, body] of refused) {
      const response = await guest.call(method, path, body);
      const text = await response.text();
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 404 });
      expect(text).not.toContain('Owner secret');
    }
    expect(
      (await guest.board.api('GET', `/api/cards/${String(hidden.cardId)}`)).body,
    ).toMatchObject({
      card: { title: 'Owner secret plan' },
      items: [expect.objectContaining({ text: 'Owner secret step' })],
    });
  });

  it('refuses the owner-only views and settings with forbidden', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    for (const [method, path, body] of ownerOnlyRoutes(ownSession)) {
      const response = await guest.call(method, path, body);
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 403 });
    }
  });

  it('lists only its own cards, sessions and projects, no spaces and no usage', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    seedHiddenWork(guest, where.elsewhere);
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    await guest.board.api('POST', '/api/spaces', { name: 'Owner space', folders: [where.root] });
    const cards = await jsonOf<CardSummary[]>(await guest.call('GET', '/api/cards'));
    expect(cards.map((summary) => summary.card.id)).toEqual([own]);
    const sessions = await jsonOf<SessionSummary[]>(await guest.call('GET', '/api/sessions'));
    expect(sessions.map((summary) => summary.session.id)).toEqual([ownSession]);
    const projects = await jsonOf<Project[]>(await guest.call('GET', '/api/projects'));
    expect(projects.map((project) => project.path)).toEqual([where.work]);
    expect(await jsonOf<unknown>(await guest.call('GET', '/api/spaces'))).toEqual([]);
    expect(await jsonOf<unknown>(await guest.call('GET', '/api/usage'))).toBeNull();
    expect((await guest.board.api('GET', '/api/cards')).body).toHaveLength(2);
  });

  it('works fully inside its own session', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    const card = `/api/cards/${String(own)}`;
    expect((await guest.call('GET', card)).status).toBe(200);
    expect((await guest.call('PATCH', card, { title: 'Renamed' })).status).toBe(200);
    expect((await guest.call('POST', `${card}/items`, { text: 'Step' })).status).toBe(201);
    expect((await guest.call('POST', `${card}/notes`, { body: 'Note' })).status).toBe(201);
    expect(
      (await guest.call('PUT', `/api/sessions/${ownSession}/icon`, { icon: null })).status,
    ).toBe(200);
    expect((await guest.call('GET', `/api/sessions/${ownSession}/process`)).status).toBe(200);
  });

  it('sees a chosen session, its card and the sessions that later join that card', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited());
    const hidden = seedHiddenWork(guest, where.elsewhere);
    const chosenCard = createCard(guest.board.seed, {
      projectId: ensureProject(guest.board.seed, where.work).id,
      title: 'Shared work',
      createdBy: 'user',
    }).id;
    seedSession(guest, chosenSession, chosenCard, where.work);
    const { status } = await guest.board.api(
      'PUT',
      `/api/remote/devices/${String(guest.deviceId)}/permissions`,
      limited({ sees: 'selected', selectedSessionIds: [chosenSession] }),
    );
    expect(status).toBe(200);
    seedSession(guest, ownSession, chosenCard, where.work);
    const cards = await jsonOf<CardSummary[]>(await guest.call('GET', '/api/cards'));
    expect(cards.map((summary) => summary.card.id)).toEqual([chosenCard]);
    expect((await guest.call('GET', `/api/sessions/${ownSession}/process`)).status).toBe(200);
    expect((await guest.call('GET', `/api/cards/${String(hidden.cardId)}`)).status).toBe(404);
    expect((await guest.call('POST', `/api/cards/${String(chosenCard)}/sessions`, {})).status).toBe(
      403,
    );
  });
});

describe('a limited device starting sessions', () => {
  it('refuses a project outside its folders, through dot-dot, a symlink or a shared name prefix', async () => {
    const where = folders();
    symlinkSync(where.elsewhere, join(where.work, 'door'));
    mkdirSync(`${where.work}2`);
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    for (const path of [
      where.elsewhere,
      `${where.work}/../elsewhere`,
      join(where.work, 'door'),
      `${where.work}2`,
    ]) {
      const response = await guest.call('POST', '/api/projects', { path });
      expect({ path, status: response.status }).toEqual({ path, status: 403 });
    }
    expect(
      (await guest.call('POST', '/api/projects', { path: join(where.work, 'app') })).status,
    ).toBe(201);
  });

  it('refuses a card in a project outside its folders', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const outside = (await guest.board.api('POST', '/api/projects', { path: where.elsewhere }))
      .body as Project;
    const response = await guest.call('POST', '/api/cards', {
      projectId: outside.id,
      title: 'Escape',
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'folder-not-allowed' });
  });

  it('refuses every way to start a session when it may not start any, and lists no recent folders', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ canCreateSessions: false }));
    seedSession(guest, hiddenSession, null, where.work);
    expect((await guest.call('POST', '/api/projects', { path: where.work })).status).toBe(403);
    expect((await guest.call('POST', '/api/cards', { projectId: 1, title: 'x' })).status).toBe(403);
    expect((await guest.call('GET', `/api/folders?path=${where.work}`)).status).toBe(403);
    expect(await jsonOf<unknown>(await guest.call('GET', '/api/recent-folders'))).toEqual([]);
  });

  it('browses only inside its folders', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    expect((await guest.call('GET', `/api/folders?path=${where.work}`)).status).toBe(200);
    expect((await guest.call('GET', `/api/folders?path=${where.root}`)).status).toBe(403);
  });

  it('refuses a session over its limit, counting the live sessions it started', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(
      limited({ allowedFolders: [where.work], sessionLimit: 1 }),
    );
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    const next = await ownCardOf(guest, where.work);
    const response = await guest.call('POST', `/api/cards/${String(next)}/sessions`, {});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'session-limit' });
  });

  it.skipIf(!tmuxAvailable())(
    'counts a launch that has not reported its session yet against the limit',
    async () => {
      const where = folders();
      const { env } = privateTmux({ TRK_CLAUDE: fakeClaude('exec sleep 30') });
      const guest = await boardWithLimitedDevice(
        limited({ allowedFolders: [where.work], sessionLimit: 1 }),
        { env },
      );
      const first = await ownCardOf(guest, where.work);
      const second = await ownCardOf(guest, where.work);
      expect((await guest.call('POST', `/api/cards/${String(first)}/sessions`, {})).status).toBe(
        201,
      );
      const refused = await guest.call('POST', `/api/cards/${String(second)}/sessions`, {});
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ reason: 'session-limit' });
    },
  );
});

describe('who may change a device permissions', () => {
  it('lets only the board machine change them, never a paired device and never the device itself', async () => {
    const guest = await boardWithLimitedDevice(limited());
    const fullToken = await pairDevice(guest, 'Owner laptop');
    const path = `/api/remote/devices/${String(guest.deviceId)}/permissions`;
    const raise = { access: 'full' };
    expect((await guest.call('PUT', path, raise)).status).toBe(403);
    const fromFull = await remoteFetch(guest.relay, path, fullToken, {
      method: 'PUT',
      body: JSON.stringify(raise),
    });
    expect(fromFull.status).toBe(403);
    expect((await guest.call('GET', '/api/remote/devices')).status).toBe(403);
    expect((await guest.call('POST', '/api/remote/pairing', {})).status).toBe(403);
    expect((await guest.board.api('PUT', path, raise)).status).toBe(200);
    expect((await guest.call('GET', '/api/remote')).status).toBe(200);
  });
});

describe.skipIf(!tmuxAvailable())('terminals of a limited device', () => {
  it('opens the terminal of its session, refuses others, and closes it at once when the session is taken away', async () => {
    const where = folders();
    const { tmux, env } = privateTmux({ TRK_CLAUDE: fakeClaude('exec cat') });
    const guest = await boardWithLimitedDevice(limited(), { env });
    const launch = () =>
      launchSession(
        tmux,
        { cwd: where.work, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
        env,
      );
    const chosenTarget = launch();
    const hiddenTarget = launch();
    seedSession(guest, chosenSession, null, where.work, chosenTarget);
    seedSession(guest, hiddenSession, null, where.work, hiddenTarget);
    const path = `/api/remote/devices/${String(guest.deviceId)}/permissions`;
    await guest.board.api(
      'PUT',
      path,
      limited({ sees: 'selected', selectedSessionIds: [chosenSession] }),
    );
    const term = (query: string) => socketUrl(guest.relay, `/term?${query}&token=${guest.token}`);
    expect(await refusalStatus(term(`target=${hiddenTarget}`))).toBe(404);
    expect(await refusalStatus(term(`session=${hiddenSession}`))).toBe(404);
    const terminal = await openSocket(term(`target=${chosenTarget}`));
    const feed = await openSocket(socketUrl(guest.relay, `/events?token=${guest.token}`));
    const closed = new Promise<void>((resolve) => {
      terminal.once('close', () => {
        resolve();
      });
    });
    expect((await guest.board.api('PUT', path, limited({ sees: 'selected' }))).status).toBe(200);
    await closed;
    await vi.waitFor(() => {
      expect(feed.readyState).toBe(WebSocket.OPEN);
    });
    expect(await refusalStatus(term(`target=${chosenTarget}`))).toBe(404);
  });
});

describe('the route table', () => {
  it('guards the card, session or attachment a route names, unless a limited device may not use it at all', () => {
    const namesAnItem = /^\^\\\/api\\\/(cards|sessions|attachments)\\\/\(/;
    const unguarded = apiRoutes
      .filter((route) => namesAnItem.test(route.pattern.source))
      .filter((route) => typeof route.access === 'string' && route.access !== 'full-access')
      .map((route) => `${route.method} ${route.pattern.source}`);
    expect(unguarded).toEqual([]);
  });
});
