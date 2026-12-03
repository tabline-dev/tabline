import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createCard,
  ensureProject,
  getSession,
  listProjects,
  recordSession,
  setSessionState,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { startTestServer, type TestServer } from './harness.ts';
import { testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const historicId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const liveId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const endedId = '2a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

interface Transcript {
  readonly id: string;
  readonly cwd: string;
  readonly records?: readonly object[];
  readonly modifiedAt?: string;
}

function writeTranscripts(projects: string, transcripts: readonly Transcript[]): void {
  for (const transcript of transcripts) {
    const folder = join(projects, transcript.cwd.replaceAll('/', '-'));
    mkdirSync(folder, { recursive: true });
    const path = join(folder, `${transcript.id}.jsonl`);
    const records = [
      { type: 'user', cwd: transcript.cwd, message: { role: 'user', content: 'Hello' } },
      ...(transcript.records ?? []),
    ];
    writeFileSync(path, records.map((record) => `${JSON.stringify(record)}\n`).join(''));
    const modified = new Date(transcript.modifiedAt ?? '2026-12-01T10:00:00Z');
    utimesSync(path, modified, modified);
  }
}

function track(server: TestServer, id: string, cwd: string, cardIdHint: number | null): void {
  recordSession(server.seed, {
    id,
    projectId: ensureProject(server.seed, cwd).id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint,
  });
}

describe('GET /api/sessions?scope=machine', () => {
  it('adds every recorded session the tracker does not list as live, newest first', async () => {
    const projects = tempFolder('trk-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, '/work/web').id,
      title: 'Card title',
      createdBy: 'user',
    });
    track(server, liveId, '/work/api', null);
    track(server, endedId, '/work/web', card.id);
    setSessionState(server.seed, endedId, 'ended');
    writeTranscripts(projects, [
      {
        id: historicId,
        cwd: '/work/app',
        records: [{ type: 'custom-title', customTitle: 'Renamed' }],
        modifiedAt: '2026-12-01T09:00:00Z',
      },
      { id: liveId, cwd: '/work/api' },
      { id: endedId, cwd: '/work/web', modifiedAt: '2026-12-01T11:00:00Z' },
    ]);
    const response = await server.api('GET', '/api/sessions?scope=machine');
    expect(response.status).toBe(200);
    const body = response.body as {
      sessions: { session: { id: string } }[];
      machine: unknown[];
      complete: boolean;
      home: string;
    };
    expect(body.sessions.map((summary) => summary.session.id)).toEqual([liveId]);
    expect(body.machine).toEqual([
      {
        id: endedId,
        title: 'Card title',
        cwd: '/work/web',
        lastActivityAt: '2026-12-01T11:00:00.000Z',
        live: false,
        cardId: card.id,
      },
      {
        id: historicId,
        title: 'Renamed',
        cwd: '/work/app',
        lastActivityAt: '2026-12-01T09:00:00.000Z',
        live: false,
        cardId: null,
      },
    ]);
    expect(body.complete).toBe(true);
    expect(body.home).not.toBe('');
  });

  it('titles a session by its first prompt, else by its id', async () => {
    const projects = tempFolder('trk-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    writeTranscripts(projects, [{ id: historicId, cwd: '/work/app' }]);
    const folder = join(projects, '-work-web');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${liveId}.jsonl`), `${JSON.stringify({ cwd: '/work/web' })}\n`);
    const response = await server.api('GET', '/api/sessions?scope=machine');
    const titles = (response.body as { machine: { id: string; title: string }[] }).machine.map(
      (session) => [session.id, session.title],
    );
    expect(titles).toEqual(
      expect.arrayContaining([
        [historicId, 'Hello'],
        [liveId, 'Session 1a1b2c3d'],
      ]),
    );
  });

  it('keeps answering the live list alone without the scope', async () => {
    const projects = tempFolder('trk-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    writeTranscripts(projects, [{ id: historicId, cwd: '/work/app' }]);
    expect((await server.api('GET', '/api/sessions')).body).toEqual([]);
  });
});

describe('POST /api/sessions/:id/resume without tmux', () => {
  it('refuses a session id that is not a Claude session id', async () => {
    const server = await startTestServer();
    const response = await server.api('POST', '/api/sessions/nope/resume', {});
    expect(response.status).toBe(400);
  });

  it('makes no card when the board cannot start sessions', async () => {
    const projects = tempFolder('trk-projects-');
    const server = await startTestServer({
      claudeProjectsFolder: projects,
      env: { ...process.env, TMUX: undefined, PATH: '/nonexistent' },
    });
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('trk-cwd-') }]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response.status).toBe(409);
    expect(listProjects(server.seed)).toEqual([]);
  });
});

describe.skipIf(!tmuxAvailable())('POST /api/sessions/:id/resume', () => {
  async function boardWithStub() {
    const seen = join(tempFolder('trk-seen-'), 'seen');
    const stub = fakeClaude(`echo "$PWD $*" > "${seen}"; sleep 30`);
    const { env } = privateTmux({ TRK_CLAUDE: stub });
    const projects = tempFolder('trk-projects-');
    const server = await startTestServer({
      env,
      claudeProjectsFolder: projects,
      claudeProcesses: testProcesses({ stubs: [stub] }),
    });
    return { server, projects, seen };
  }

  it('makes a card in the project of the session folder and resumes the session there', async () => {
    const { server, projects, seen } = await boardWithStub();
    const cwd = tempFolder('trk-cwd-');
    writeTranscripts(projects, [
      { id: historicId, cwd, records: [{ type: 'ai-title', aiTitle: 'Old work' }] },
    ]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response.status).toBe(201);
    const body = response.body as { cardId: number; target: string; sessionId: string };
    expect(body).toMatchObject({ sessionId: historicId, target: expect.any(String) as string });
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').trim() !== '');
    expect(readFileSync(seen, 'utf8').trim()).toBe(`${cwd} --resume ${historicId}`);
    const card = await server.api('GET', `/api/cards/${String(body.cardId)}`);
    expect(card.body).toMatchObject({
      card: { title: 'Old work', status: 'in_progress' },
      project: { path: cwd },
    });
    expect(getSession(server.seed, historicId)).toMatchObject({
      cardId: body.cardId,
      tmuxTarget: body.target,
    });
  });

  it('starts no second copy and makes no second card when picked twice', async () => {
    const { server, projects } = await boardWithStub();
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('trk-cwd-') }]);
    const first = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    const second = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });

  it('answers 404 for a session with no transcript on this machine', async () => {
    const { server } = await boardWithStub();
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response.status).toBe(404);
  });

  it('makes no card when the session folder is gone', async () => {
    const { server, projects } = await boardWithStub();
    const cwd = join(tempFolder('trk-cwd-'), 'removed');
    writeTranscripts(projects, [{ id: historicId, cwd }]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response).toEqual({
      status: 409,
      body: { error: `Folder ${cwd} does not exist` },
    });
    expect(listProjects(server.seed)).toEqual([]);
  });
});
