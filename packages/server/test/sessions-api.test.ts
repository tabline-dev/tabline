import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createCard, ensureProject, recordSession, recordStop } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { liveTargets, tmuxAvailable } from '../src/tmux.ts';
import { startTestServer } from './harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const otherSessionId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

async function withProjectCard(env?: NodeJS.ProcessEnv) {
  const folder = tempFolder('trk-sessions-api-');
  const server = await startTestServer(env === undefined ? {} : { env });
  const project = await server.api('POST', '/api/projects', { path: folder });
  const projectId = (project.body as { id: number }).id;
  const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  const cardId = (card.body as { card: { id: number } }).card.id;
  return { server, folder, projectId, cardId };
}

function projectNameOf(setup: Awaited<ReturnType<typeof withProjectCard>>): string {
  return basename(setup.folder);
}

function sessionOf(
  setup: Awaited<ReturnType<typeof withProjectCard>>,
  id: string,
  cardId: number | null,
) {
  recordSession(setup.server.seed, {
    id,
    projectId: setup.projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
  });
}

describe('POST /api/cards/:id/sessions without tmux', () => {
  it('answers 404 for a card that does not exist', async () => {
    const server = await startTestServer();
    const response = await server.api('POST', '/api/cards/99/sessions', {});
    expect(response.status).toBe(404);
  });

  it('refuses a resume id that is not a Claude session id', async () => {
    const { server, cardId } = await withProjectCard();
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      resume: '--dangerous',
    });
    expect(response.status).toBe(400);
  });

  it('refuses a resume id that is not a string', async () => {
    const { server, cardId } = await withProjectCard();
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      resume: 5,
    });
    expect(response.status).toBe(400);
  });

  it('refuses to resume a session of another card', async () => {
    const setup = await withProjectCard();
    const other = await setup.server.api('POST', '/api/cards', {
      projectId: setup.projectId,
      title: 'Other',
    });
    const otherId = (other.body as { card: { id: number } }).card.id;
    sessionOf(setup, sessionId, otherId);
    const response = await setup.server.api('POST', `/api/cards/${String(setup.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: `Session ${sessionId} does not belong to card #${String(setup.cardId)}`,
    });
  });

  it('refuses to resume a session that has no card', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, null);
    const response = await setup.server.api('POST', `/api/cards/${String(setup.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(409);
  });

  it('says the board needs tmux when tmux is not installed', async () => {
    const { server, cardId } = await withProjectCard({ PATH: '/nonexistent' });
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {});
    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'The board needs tmux to start sessions; install it and restart the board',
    });
  });
});

describe('GET /api/sessions', () => {
  it('lists live sessions with their project and card', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    sessionOf(setup, otherSessionId, null);
    const response = await setup.server.api('GET', '/api/sessions');
    expect(response.status).toBe(200);
    const listed = response.body as {
      session: { id: string; cardId: number | null };
      projectName: string;
      cardTitle: string | null;
    }[];
    expect(
      listed.map((entry) => ({
        id: entry.session.id,
        cardId: entry.session.cardId,
        projectName: entry.projectName,
        cardTitle: entry.cardTitle,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          id: sessionId,
          cardId: setup.cardId,
          projectName: projectNameOf(setup),
          cardTitle: 'Fix login',
        },
        { id: otherSessionId, cardId: null, projectName: projectNameOf(setup), cardTitle: null },
      ]),
    );
    expect(listed).toHaveLength(2);
  });
});

describe('POST /api/sessions/:id/card', () => {
  it('creates a card for a session without one and binds the session', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, null);
    recordStop(setup.server.seed, sessionId, 'Port the parser');
    const response = await setup.server.api('POST', `/api/sessions/${sessionId}/card`, {});
    expect(response.status).toBe(201);
    const view = response.body as {
      card: { id: number; title: string; status: string; projectId: number };
      sessions: { id: string }[];
    };
    expect(view.card).toMatchObject({
      title: 'Port the parser',
      status: 'in_progress',
      projectId: setup.projectId,
    });
    expect(view.sessions.map((session) => session.id)).toEqual([sessionId]);
  });

  it('answers 409 with the existing card when the session already has one', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    const response = await setup.server.api('POST', `/api/sessions/${sessionId}/card`, {});
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ card: { id: setup.cardId, title: 'Fix login' } });
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const server = await startTestServer();
    const response = await server.api('POST', `/api/sessions/${sessionId}/card`, {});
    expect(response.status).toBe(404);
  });

  it('refuses a session id that is not a Claude session id', async () => {
    const server = await startTestServer();
    const response = await server.api('POST', '/api/sessions/not-a-session/card', {});
    expect(response).toEqual({
      status: 400,
      body: { error: 'session must be a Claude session id' },
    });
  });
});

describe.skipIf(!tmuxAvailable())('POST /api/cards/:id/sessions with tmux', () => {
  it('starts a session in the project folder with the card in its environment', async () => {
    const seen = join(tempFolder('trk-seen-'), 'seen');
    const claude = fakeClaude(`echo "$TRK_CARD_ID $PWD $*" > "${seen}"; sleep 30`);
    const { tmux, env } = privateTmux({ TRK_CLAUDE: claude });
    const { server, folder, cardId } = await withProjectCard(env);
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {});
    expect(response.status).toBe(201);
    const target = (response.body as { target: string }).target;
    expect(target).toMatch(/^trk-[0-9a-f]{8}$/);
    expect(liveTargets(tmux)?.targets.has(target)).toBe(true);
    await waitFor(() => existsSync(seen));
    expect(readFileSync(seen, 'utf8').trim()).toBe(`${String(cardId)} ${folder}`);
  });

  it('resumes a session of the card', async () => {
    const seen = join(tempFolder('trk-seen-'), 'seen');
    const claude = fakeClaude(`echo "$*" > "${seen}"; sleep 30`);
    const { env } = privateTmux({ TRK_CLAUDE: claude });
    const setup = await withProjectCard(env);
    sessionOf(setup, sessionId, setup.cardId);
    sessionOf(setup, otherSessionId, null);
    const response = await setup.server.api('POST', `/api/cards/${String(setup.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(201);
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').trim() !== '');
    expect(readFileSync(seen, 'utf8').trim()).toBe(`--resume ${sessionId}`);
  });

  it('refuses to start a session in a project folder that no longer exists', async () => {
    const { env } = privateTmux({ TRK_CLAUDE: fakeClaude('sleep 30') });
    const setup = await withProjectCard(env);
    rmSync(setup.folder, { recursive: true });
    const response = await setup.server.api(
      'POST',
      `/api/cards/${String(setup.cardId)}/sessions`,
      {},
    );
    expect(response).toEqual({
      status: 409,
      body: { error: `Folder ${setup.folder} does not exist` },
    });
  });

  it('answers 409 for a project folder whose name tmux cannot pass', async () => {
    const { env } = privateTmux({ TRK_CLAUDE: fakeClaude('sleep 30') });
    const setup = await withProjectCard(env);
    const awkward = join(setup.folder, String.raw`odd\;`);
    mkdirSync(awkward);
    const project = ensureProject(setup.server.seed, awkward);
    const card = createCard(setup.server.seed, {
      projectId: project.id,
      title: 'Odd folder',
      createdBy: 'user',
    });
    const response = await setup.server.api('POST', `/api/cards/${String(card.id)}/sessions`, {});
    expect(response.status).toBe(409);
    expect((response.body as { error: string }).error).toContain('cannot pass an argument');
  });

  it('answers 409 with the reason when the program exits at once', async () => {
    const claude = fakeClaude('exit 1');
    const { env } = privateTmux({ TRK_CLAUDE: claude });
    const { server, cardId } = await withProjectCard(env);
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {});
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: `${claude} exited as soon as it started` });
  });
});
