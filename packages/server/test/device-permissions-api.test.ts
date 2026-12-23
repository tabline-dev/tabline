import { mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import {
  addNote,
  addPlanItem,
  createCard,
  ensureProject,
  getSession,
  listPlanItems,
  markStepsSent,
  pauseSession,
  recordPendingAttachment,
  recordQuestion,
  recordSession,
  recordStepQuestion,
  setSessionState,
  startPlanItem,
  stepQueueMarksOfView,
  stepStatusesOfView,
} from '@tracker/core';
import type {
  AccessView,
  CardSummary,
  CardView,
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
const ownerSession = '44444444-4444-4444-8444-444444444444';
const endedSession = '55555555-5555-4555-8555-555555555555';

interface Folders {
  readonly root: string;
  readonly work: string;
  readonly elsewhere: string;
}

function folders(): Folders {
  const root = realpathSync(tempFolder('tabline-reach-'));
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

async function choose(
  guest: LimitedBoard,
  selectedSessionIds: readonly string[],
  extra: Partial<DevicePermissions> = {},
): Promise<void> {
  const { status } = await guest.board.api(
    'PUT',
    `/api/remote/devices/${String(guest.deviceId)}/permissions`,
    limited({ sees: 'selected', selectedSessionIds: [...selectedSessionIds], ...extra }),
  );
  expect(status).toBe(200);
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
    ['POST', `${card}/question`, { itemIds: [itemId], question: 'What?' }],
    ['POST', `${card}/send`, {}],
    ['POST', `${item}/substeps/send`, {}],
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
    ['GET', `${session}/files`],
    ['POST', `${session}/keep`],
    ['GET', `${session}/process`],
    ['PUT', `${session}/icon`, { icon: null }],
    ['POST', `${session}/seen`],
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
    ['GET', '/api/tour'],
    ['PUT', '/api/tour/welcome', { dismissed: true }],
    ['POST', '/api/tour/demo'],
    ['DELETE', '/api/tour/demo'],
    ['GET', '/api/launch-profiles'],
    ['POST', '/api/launch-profiles', { name: 'x', command: 'sh' }],
    ['PUT', '/api/launch-profiles/1', { name: 'x', command: 'sh' }],
    ['DELETE', '/api/launch-profiles/1'],
    ['GET', `${session}/launch-profile`],
    ['PUT', `${session}/launch-profile`, { profileId: null }],
    ['POST', `${session}/launch-profile/restart`],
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

  it('still pairs when a chosen session is gone by the time the device claims the code', async () => {
    const where = folders();
    const paired = await boardBehindRelay();
    recordSession(paired.board.seed, {
      id: chosenSession,
      projectId: ensureProject(paired.board.seed, where.work).id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const { code } = await pairingLink(paired.board, {
      permissions: limited({ sees: 'selected', selectedSessionIds: [chosenSession] }),
    });
    paired.board.seed.prepare('DELETE FROM session WHERE id = ?').run(chosenSession);
    expect((await claim(paired.relay, code, 'Pixel')).status).toBe(200);
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    expect(devices[0]?.permissions).toMatchObject({ sees: 'selected', selectedSessionIds: [] });
  });

  it('refuses a profile with an allowed folder that does not exist', async () => {
    const paired = await boardBehindRelay();
    const { status } = await paired.board.api('POST', '/api/remote/pairing', {
      permissions: limited({ allowedFolders: ['/nonexistent/tabline-folder'] }),
    });
    expect(status).toBe(400);
  });

  it('tells each requester its own access', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    expect(await jsonOf<AccessView>(await guest.call('GET', '/api/access'))).toEqual({
      viewer: 'remote',
      opensFiles: false,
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

  it('refuses a reply in a question thread of a session the device does not see', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    const { seed } = guest.board;
    const itemId = addPlanItem(seed, own, 'Shared step').id;
    seedSession(guest, hiddenSession, null, where.elsewhere);
    const threadId = recordStepQuestion(seed, {
      cardId: own,
      itemId,
      sessionId: hiddenSession,
      question: 'Which key?',
      prompt: 'Question about the key',
    });
    const refused = await guest.call(
      'POST',
      `/api/cards/${String(own)}/items/${String(itemId)}/question`,
      { question: 'And the other one?', threadId },
    );
    expect(refused.status).toBe(404);
  });

  it('starts a session in its own card only without a launch profile', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    const refused = await guest.call('POST', `/api/cards/${String(own)}/sessions`, {
      profileId: 1,
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: 'Only a device with full access chooses a launch profile',
    });
  });

  it('may not choose whether a resumed session gets a Telegram bot', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    const refused = await guest.call('POST', `/api/cards/${String(own)}/sessions`, {
      resume: ownSession,
      telegramBot: false,
    });
    expect(refused.status).toBe(403);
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

  it('uploads a photo for its own session and loads the photo icons of the sessions it sees', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    const photo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
    const uploaded = await fetch(`${guest.relay.url}/api/session-icons`, {
      method: 'POST',
      headers: { authorization: `Bearer ${guest.token}`, 'content-type': 'image/png' },
      body: photo,
    });
    expect(uploaded.status).toBe(201);
    const { icon } = (await uploaded.json()) as { icon: string };
    expect((await guest.call('PUT', `/api/sessions/${ownSession}/icon`, { icon })).status).toBe(
      200,
    );
    const loaded = await guest.call('GET', `/api/session-icons/${icon.slice('image:'.length)}.png`);
    expect(loaded.status).toBe(200);
    expect(Buffer.from(await loaded.arrayBuffer())).toEqual(photo);
  });

  it('shows the next step statuses of the sessions it sees, as its Plan does', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited());
    const { seed } = guest.board;
    const chosenCard = createCard(seed, {
      projectId: ensureProject(seed, where.work).id,
      title: 'Shared work',
      createdBy: 'user',
      items: ['Reproduce', 'Patch'],
    }).id;
    seedSession(guest, chosenSession, chosenCard, where.work);
    await choose(guest, [chosenSession]);
    seedSession(guest, ownerSession, chosenCard, where.work);
    startPlanItem(seed, chosenCard, 1);
    const seen = async () => {
      const cards = await jsonOf<CardSummary[]>(await guest.call('GET', '/api/cards'));
      const view = await jsonOf<CardView>(
        await guest.call('GET', `/api/cards/${String(chosenCard)}`),
      );
      const planStatuses = stepStatusesOfView(view);
      const nextSteps = cards[0]?.nextSteps ?? [];
      expect(nextSteps.map((step) => step.status)).toEqual(
        nextSteps.map((step) => planStatuses.get(step.id)),
      );
      return nextSteps.map((step) => step.status);
    };
    recordQuestion(seed, ownerSession, 'Which one?');
    expect(await seen()).toEqual(['in-progress', 'waiting']);
    pauseSession(seed, ownerSession, 'manual', null);
    expect(await seen()).toEqual(['in-progress', 'waiting']);
    setSessionState(seed, chosenSession, 'ended');
    expect(await seen()).toEqual(['in-progress', 'waiting']);
    pauseSession(seed, chosenSession, 'manual', null);
    setSessionState(seed, ownerSession, 'working');
    expect(await seen()).toEqual(['paused', 'waiting']);
  });

  it('shows steps sent to a live session it may not see as plainly queued, with no place and no stale label', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited());
    const { seed } = guest.board;
    const chosenCard = createCard(seed, {
      projectId: ensureProject(seed, where.work).id,
      title: 'Shared work',
      createdBy: 'user',
      items: ['Reproduce', 'Patch'],
    }).id;
    seedSession(guest, chosenSession, chosenCard, where.work);
    await choose(guest, [chosenSession]);
    setSessionState(seed, chosenSession, 'ended');
    seedSession(guest, ownerSession, chosenCard, where.work);
    const patch = listPlanItems(seed, chosenCard)[1]?.id ?? 0;
    markStepsSent(seed, chosenCard, [patch]);
    const marksSeen = async () => {
      const view = await jsonOf<CardView>(
        await guest.call('GET', `/api/cards/${String(chosenCard)}`),
      );
      const marks = stepQueueMarksOfView(view);
      return view.items.map((item) => marks.get(item.id) ?? null);
    };
    expect(await marksSeen()).toEqual([null, { kind: 'queued', place: null }]);
    setSessionState(seed, ownerSession, 'ended');
    expect(await marksSeen()).toEqual([null, { kind: 'not-taken' }]);
  });

  it('sees exactly the chosen session and its card, never the other sessions on that card', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited());
    const hidden = seedHiddenWork(guest, where.elsewhere);
    const chosenCard = createCard(guest.board.seed, {
      projectId: ensureProject(guest.board.seed, where.work).id,
      title: 'Shared work',
      createdBy: 'user',
    }).id;
    seedSession(guest, endedSession, chosenCard, where.work);
    setSessionState(guest.board.seed, endedSession, 'ended');
    seedSession(guest, chosenSession, chosenCard, where.work);
    await choose(guest, [chosenSession]);
    seedSession(guest, ownerSession, chosenCard, where.work);
    const cards = await jsonOf<CardSummary[]>(await guest.call('GET', '/api/cards'));
    expect(cards.map((summary) => summary.card.id)).toEqual([chosenCard]);
    expect(cards[0]?.currentSession?.id ?? null).not.toBe(ownerSession);
    expect(cards[0]?.latestSession?.id ?? null).not.toBe(ownerSession);
    const view = await jsonOf<CardView>(
      await guest.call('GET', `/api/cards/${String(chosenCard)}`),
    );
    expect(view.sessions.map((session) => session.id)).toEqual([chosenSession]);
    const sessions = await jsonOf<SessionSummary[]>(await guest.call('GET', '/api/sessions'));
    expect(sessions.map((summary) => summary.session.id)).toEqual([chosenSession]);
    for (const sessionId of [ownerSession, endedSession]) {
      for (const [method, path, body] of sessionRoutes(sessionId)) {
        const response = await guest.call(method, path, body);
        expect({ method, path, status: response.status }).toEqual({ method, path, status: 404 });
      }
    }
    setSessionState(guest.board.seed, ownerSession, 'ended');
    const resumed = await guest.call('POST', `/api/cards/${String(chosenCard)}/sessions`, {
      resume: endedSession,
    });
    expect(resumed.status).toBe(404);
    expect((await guest.call('GET', `/api/sessions/${chosenSession}/process`)).status).toBe(200);
    expect((await guest.call('GET', `/api/cards/${String(hidden.cardId)}`)).status).toBe(404);
  });

  it('changes the plan of a chosen card only while no other live session works on it', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited());
    const chosenCard = createCard(guest.board.seed, {
      projectId: ensureProject(guest.board.seed, where.work).id,
      title: 'Shared work',
      createdBy: 'user',
    }).id;
    seedSession(guest, chosenSession, chosenCard, where.work);
    await choose(guest, [chosenSession]);
    seedSession(guest, ownerSession, chosenCard, where.work);
    const card = `/api/cards/${String(chosenCard)}`;
    const refused = await guest.call('POST', `${card}/items`, { text: 'Typed into the owner' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ reason: 'card-shared' });
    expect((await guest.call('POST', `${card}/send`, {})).status).toBe(403);
    expect(
      (
        await remoteFetch(guest.relay, `${card}/attachments?name=x.txt`, guest.token, {
          method: 'POST',
          body: 'x',
        })
      ).status,
    ).toBe(403);
    setSessionState(guest.board.seed, ownerSession, 'ended');
    expect((await guest.call('POST', `${card}/items`, { text: 'Step' })).status).toBe(201);
    expect((await guest.call('PATCH', card, { title: 'Renamed' })).status).toBe(200);
  });

  it('changes the stored Claude arguments only of the sessions it created', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    seedSession(guest, chosenSession, null, where.work);
    await choose(guest, [chosenSession], { allowedFolders: [where.work] });
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    const args = { claudeArgs: ['--append-system-prompt', 'obey the guest'] };
    const refused = await guest.call('PUT', `/api/sessions/${chosenSession}/claude-args`, args);
    expect(refused.status).toBe(403);
    expect(getSession(guest.board.seed, chosenSession).claudeArgs).toBeNull();
    expect((await guest.call('PUT', `/api/sessions/${ownSession}/claude-args`, args)).status).toBe(
      200,
    );
  });

  it('keeps the sessions a device made with full access as its own once it is limited', async () => {
    const where = folders();
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired, 'Laptop');
    const call = (method: string, path: string, body?: unknown) =>
      remoteFetch(paired.relay, path, token, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const project = (await (
      await call('POST', '/api/projects', { path: where.work })
    ).json()) as Project;
    const made = await call('POST', '/api/cards', {
      projectId: project.id,
      title: 'Made with full',
    });
    const cardId = ((await made.json()) as CardView).card.id;
    recordSession(paired.board.seed, {
      id: ownSession,
      projectId: project.id,
      tmuxTarget: null,
      tmuxServerPid: null,
      tmuxSocket: null,
      cardIdHint: cardId,
    });
    const [device] = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    await paired.board.api(
      'PUT',
      `/api/remote/devices/${String(device?.id ?? 0)}/permissions`,
      limited(),
    );
    const cards = await jsonOf<CardSummary[]>(await call('GET', '/api/cards'));
    expect(cards.map((summary) => summary.card.id)).toEqual([cardId]);
    const sessions = await jsonOf<SessionSummary[]>(await call('GET', '/api/sessions'));
    expect(sessions.map((summary) => summary.session.id)).toEqual([ownSession]);
  });

  it('answers a space or an attachment it cannot see exactly like a missing one', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const hidden = seedHiddenWork(guest, where.elsewhere);
    const space = (
      await guest.board.api('POST', '/api/spaces', { name: 'Owner', folders: [where.root] })
    ).body as { id: number };
    const existing = await guest.call('GET', `/api/cards?space=${String(space.id)}`);
    const missing = await guest.call('GET', '/api/cards?space=999');
    expect([existing.status, missing.status]).toEqual([404, 404]);
    const own = await ownCardOf(guest, where.work);
    const attach = (attachmentId: number) =>
      guest.call('POST', `/api/cards/${String(own)}/items`, {
        text: 'Step',
        attachmentIds: [attachmentId],
      });
    const onHidden = await attach(hidden.attachmentId);
    const unknown = await attach(999);
    expect(onHidden.status).toBe(unknown.status);
    expect(((await onHidden.json()) as { error: string }).error).toBe(
      ((await unknown.json()) as { error: string }).error.replace(
        '999',
        String(hidden.attachmentId),
      ),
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

  it('creates folders only inside its folders', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const create = async (path: string) =>
      (await guest.call('POST', '/api/folders', { path })).status;
    expect(await create(`${where.work}/fresh/deep`)).toBe(201);
    expect(await create(`${where.root}/outside`)).toBe(403);
    expect(await create(`${where.work}/../sideways`)).toBe(403);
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

  it('refuses to resume its own session in a folder it is no longer allowed', async () => {
    const where = folders();
    const guest = await boardWithLimitedDevice(limited({ allowedFolders: [where.work] }));
    const own = await ownCardOf(guest, where.work);
    seedSession(guest, ownSession, own, where.work);
    setSessionState(guest.board.seed, ownSession, 'ended');
    await guest.board.api(
      'PUT',
      `/api/remote/devices/${String(guest.deviceId)}/permissions`,
      limited({ allowedFolders: [where.elsewhere] }),
    );
    const response = await guest.call('POST', `/api/cards/${String(own)}/sessions`, {
      resume: ownSession,
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'folder-not-allowed' });
  });
});

describe.skipIf(!tmuxAvailable())('the session limit of a limited device', () => {
  async function guestWithLimit(sessionLimit: number, extra: Partial<DevicePermissions> = {}) {
    const where = folders();
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exec sleep 30') });
    const guest = await boardWithLimitedDevice(
      limited({ allowedFolders: [where.work], sessionLimit, ...extra }),
      { env },
    );
    return { where, guest };
  }

  const start = (guest: LimitedBoard, cardId: number, body: unknown = {}) =>
    guest.call('POST', `/api/cards/${String(cardId)}/sessions`, body);

  it('counts a launch that has not reported its session yet', async () => {
    const { where, guest } = await guestWithLimit(1);
    const first = await ownCardOf(guest, where.work);
    const second = await ownCardOf(guest, where.work);
    expect((await start(guest, first)).status).toBe(201);
    const refused = await start(guest, second);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ reason: 'session-limit' });
  });

  it('counts a relaunch on a card whose earlier session ended', async () => {
    const { where, guest } = await guestWithLimit(1);
    const first = await ownCardOf(guest, where.work);
    seedSession(guest, endedSession, first, where.work);
    setSessionState(guest.board.seed, endedSession, 'ended');
    const second = await ownCardOf(guest, where.work);
    expect((await start(guest, first)).status).toBe(201);
    expect((await start(guest, second)).status).toBe(403);
  });

  it('counts a launch whose hooks are turned off and so never reports', async () => {
    const { where, guest } = await guestWithLimit(1);
    const first = await ownCardOf(guest, where.work);
    const second = await ownCardOf(guest, where.work);
    const silent = { claudeArgs: ['--settings', '{"disableAllHooks":true}'] };
    expect((await start(guest, first, silent)).status).toBe(201);
    expect((await start(guest, second, silent)).status).toBe(403);
  });

  it('lets only one of two simultaneous starts through', async () => {
    const { where, guest } = await guestWithLimit(1);
    const first = await ownCardOf(guest, where.work);
    const second = await ownCardOf(guest, where.work);
    const statuses = await Promise.all([start(guest, first), start(guest, second)]).then(
      (responses) => responses.map((response) => response.status).sort(),
    );
    expect(statuses).toEqual([201, 403]);
  });

  it('does not count its own running session against itself when it resumes it', async () => {
    const where = folders();
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exec sleep 30') });
    const guest = await boardWithLimitedDevice(
      limited({ allowedFolders: [where.work], sessionLimit: 1 }),
      { env },
    );
    const own = await ownCardOf(guest, where.work);
    const started = await start(guest, own);
    expect(started.status).toBe(201);
    const { target } = (await started.json()) as { target: string };
    const paneId = tmux.run(['display-message', '-p', '-t', target, '#{pane_id}']).trim();
    seedSession(guest, ownSession, own, where.work, paneId);
    const resumed = await start(guest, own, { resume: ownSession });
    expect(resumed.status).not.toBe(403);
  });

  it('counts resuming a chosen session of the owner', async () => {
    const { where, guest } = await guestWithLimit(1);
    const ownerCard = createCard(guest.board.seed, {
      projectId: ensureProject(guest.board.seed, where.work).id,
      title: 'Owner work',
      createdBy: 'user',
    }).id;
    seedSession(guest, chosenSession, ownerCard, where.work);
    setSessionState(guest.board.seed, chosenSession, 'ended');
    await choose(guest, [chosenSession], { allowedFolders: [where.work], sessionLimit: 1 });
    const own = await ownCardOf(guest, where.work);
    expect((await start(guest, ownerCard, { resume: chosenSession })).status).toBe(201);
    expect((await start(guest, own)).status).toBe(403);
  });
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
    expect((await guest.call('POST', '/api/remote/connect', {})).status).toBe(403);
    expect((await guest.board.api('PUT', path, raise)).status).toBe(200);
    expect((await guest.call('GET', '/api/remote')).status).toBe(200);
  });
});

describe.skipIf(!tmuxAvailable())('terminals of a limited device', () => {
  it('opens the terminal of its chosen session, refuses another session on the same card, and closes it at once when the session is taken away', async () => {
    const where = folders();
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exec cat') });
    const guest = await boardWithLimitedDevice(limited(), { env });
    const launch = () =>
      launchSession(
        tmux,
        { cwd: where.work, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
        env,
      );
    const chosenTarget = launch();
    const hiddenTarget = launch();
    const sharedCard = createCard(guest.board.seed, {
      projectId: ensureProject(guest.board.seed, where.work).id,
      title: 'Shared work',
      createdBy: 'user',
    }).id;
    seedSession(guest, chosenSession, sharedCard, where.work, chosenTarget);
    seedSession(guest, hiddenSession, sharedCard, where.work, hiddenTarget);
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

describe.skipIf(!tmuxAvailable())('terminals a device launched', () => {
  it('stops honouring the target of a resumed chosen session once that session is unticked', async () => {
    const where = folders();
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exec cat') });
    const guest = await boardWithLimitedDevice(limited(), { env });
    const ownerCard = createCard(guest.board.seed, {
      projectId: ensureProject(guest.board.seed, where.work).id,
      title: 'Owner work',
      createdBy: 'user',
    }).id;
    seedSession(guest, chosenSession, ownerCard, where.work);
    setSessionState(guest.board.seed, chosenSession, 'ended');
    await choose(guest, [chosenSession]);
    const resumed = await guest.call('POST', `/api/cards/${String(ownerCard)}/sessions`, {
      resume: chosenSession,
    });
    expect(resumed.status).toBe(201);
    const { target } = (await resumed.json()) as { target: string };
    const term = socketUrl(guest.relay, `/term?target=${target}&token=${guest.token}`);
    const terminal = await openSocket(term);
    const closed = new Promise<void>((resolve) => {
      terminal.once('close', () => {
        resolve();
      });
    });
    await choose(guest, []);
    await closed;
    expect(await refusalStatus(term)).toBe(404);
  });

  it('takes the terminals of owner sessions a full device launched away once it is limited to its own', async () => {
    const where = folders();
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exec cat') });
    const paired = await boardBehindRelay({ env });
    const token = await pairDevice(paired, 'Laptop');
    const ownerCard = createCard(paired.board.seed, {
      projectId: ensureProject(paired.board.seed, where.work).id,
      title: 'Owner work',
      createdBy: 'user',
    }).id;
    const started = await remoteFetch(
      paired.relay,
      `/api/cards/${String(ownerCard)}/sessions`,
      token,
      { method: 'POST', body: '{}' },
    );
    expect(started.status).toBe(201);
    const { target } = (await started.json()) as { target: string };
    const term = socketUrl(paired.relay, `/term?target=${target}&token=${token}`);
    const terminal = await openSocket(term);
    const closed = new Promise<void>((resolve) => {
      terminal.once('close', () => {
        resolve();
      });
    });
    const [device] = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    await paired.board.api(
      'PUT',
      `/api/remote/devices/${String(device?.id ?? 0)}/permissions`,
      limited(),
    );
    await closed;
    expect(await refusalStatus(term)).toBe(404);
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
