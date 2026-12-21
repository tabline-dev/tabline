import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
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
import { claudeEntry, testProcesses } from './process-harness.ts';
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
    const projects = tempFolder('tabline-projects-');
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

  it('titles an ended session by its own title before the title of its card', async () => {
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, '/work/trash').id,
      title: 'trash',
      createdBy: 'user',
    });
    track(server, endedId, '/work/trash', card.id);
    setSessionState(server.seed, endedId, 'ended');
    writeTranscripts(projects, [
      {
        id: endedId,
        cwd: '/work/trash',
        records: [{ type: 'ai-title', aiTitle: 'Video site does not load' }],
      },
    ]);
    const response = await server.api('GET', '/api/sessions?scope=machine');
    expect(response.body).toMatchObject({
      machine: [{ id: endedId, title: 'Video site does not load', cardId: card.id }],
    });
  });

  it('lists only the sessions whose folder is in the chosen space', async () => {
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    const work = tempFolder('tabline-space-');
    const space = (await server.api('POST', '/api/spaces', { name: 'Work', folders: [work] }))
      .body as { id: number };
    track(server, liveId, `${work}/api`, null);
    writeTranscripts(projects, [
      { id: historicId, cwd: `${work}/app/web` },
      { id: endedId, cwd: `${work}-other` },
    ]);
    const response = await server.api(
      'GET',
      `/api/sessions?scope=machine&space=${String(space.id)}`,
    );
    const body = response.body as {
      sessions: { session: { id: string } }[];
      machine: { id: string }[];
    };
    expect(body.sessions.map((summary) => summary.session.id)).toEqual([liveId]);
    expect(body.machine.map((session) => session.id)).toEqual([historicId]);
  });

  it('places a session whose folder was reached through a symlink by its real folder', async () => {
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    const work = tempFolder('tabline-space-');
    const link = `${tempFolder('tabline-link-')}/work`;
    symlinkSync(work, link);
    const space = (await server.api('POST', '/api/spaces', { name: 'Work', folders: [work] }))
      .body as { id: number };
    writeTranscripts(projects, [{ id: historicId, cwd: link }]);
    const response = await server.api(
      'GET',
      `/api/sessions?scope=machine&space=${String(space.id)}`,
    );
    const body = response.body as { machine: { id: string }[] };
    expect(body.machine.map((session) => session.id)).toEqual([historicId]);
  });

  it('titles a session by its first prompt, else by its id', async () => {
    const projects = tempFolder('tabline-projects-');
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

  it('cuts long titles and first prompts to 200 characters', async () => {
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    writeTranscripts(projects, [
      {
        id: historicId,
        cwd: '/work/app',
        records: [{ type: 'custom-title', customTitle: `  ${'Я'.repeat(500)}  ` }],
      },
    ]);
    const response = await server.api('GET', '/api/sessions?scope=machine');
    const [session] = (response.body as { machine: { title: string }[] }).machine;
    expect(session?.title).toBe('Я'.repeat(200));
  });

  it('keeps answering the live list alone without the scope', async () => {
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({ claudeProjectsFolder: projects });
    writeTranscripts(projects, [{ id: historicId, cwd: '/work/app' }]);
    expect((await server.api('GET', '/api/sessions')).body).toEqual([]);
  });
});

describe('GET /api/machine', () => {
  it('names the home folder of the user the board runs as', async () => {
    const server = await startTestServer({
      env: { ...process.env, TMUX: undefined, HOME: '/home/someone' },
    });
    expect((await server.api('GET', '/api/machine')).body).toEqual({ userHome: '/home/someone' });
  });
});

describe('POST /api/sessions/:id/resume without tmux', () => {
  it('refuses a session id that is not a Claude session id', async () => {
    const server = await startTestServer();
    const response = await server.api('POST', '/api/sessions/nope/resume', {});
    expect(response.status).toBe(400);
  });

  it('makes no card when the board cannot start sessions', async () => {
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({
      claudeProjectsFolder: projects,
      env: { ...process.env, TMUX: undefined, PATH: '/nonexistent' },
    });
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('tabline-cwd-') }]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response.status).toBe(409);
    expect(listProjects(server.seed)).toEqual([]);
  });
});

describe.skipIf(!tmuxAvailable())('POST /api/sessions/:id/resume', () => {
  async function boardWithStub(
    script = 'sleep 30',
    fixed: ReadonlyMap<number, ReturnType<typeof claudeEntry>> = new Map(),
  ) {
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const stub = fakeClaude(`echo "$PWD $*" >> "${seen}"; ${script}`);
    const { env, tmux } = privateTmux({ TABLINE_CLAUDE: stub });
    const projects = tempFolder('tabline-projects-');
    const server = await startTestServer({
      env,
      claudeProjectsFolder: projects,
      claudeProcesses: testProcesses({ stubs: [stub], fixed }),
    });
    const starts = () => (existsSync(seen) ? readFileSync(seen, 'utf8').trim().split('\n') : []);
    return { server, projects, seen, tmux, starts };
  }

  function leavesNothing(server: TestServer) {
    expect(listProjects(server.seed)).toEqual([]);
    expect(server.seed.prepare('SELECT count(*) AS count FROM card').get()).toEqual({ count: 0 });
    expect(server.seed.prepare('SELECT count(*) AS count FROM session').get()).toEqual({
      count: 0,
    });
  }

  it('makes no card while the session runs in a Claude Code outside tmux', async () => {
    const { server, projects, starts } = await boardWithStub(
      'sleep 30',
      new Map([[4242, claudeEntry('--resume', historicId)]]),
    );
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('tabline-cwd-') }]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response).toMatchObject({ status: 409, body: { reason: 'running-elsewhere' } });
    leavesNothing(server);
    expect(starts()).toEqual([]);
  });

  it('takes back the card it made when Claude Code fails to start', async () => {
    const { server, projects } = await boardWithStub('exit 1');
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('tabline-cwd-') }]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response.status).toBe(409);
    leavesNothing(server);
  });

  it('starts one copy and makes one card for two picks that arrive together', async () => {
    const { server, projects, starts } = await boardWithStub();
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('tabline-cwd-') }]);
    const responses = await Promise.all([
      server.api('POST', `/api/sessions/${historicId}/resume`, {}),
      server.api('POST', `/api/sessions/${historicId}/resume`, {}),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(responses[0].body).toEqual(responses[1].body);
    expect(server.seed.prepare('SELECT count(*) AS count FROM card').get()).toEqual({ count: 1 });
    await waitFor(() => starts().length > 0);
    expect(starts()).toHaveLength(1);
  });

  it('files a session from a repository subfolder under the repository and resumes it in the subfolder every time', async () => {
    const { server, projects, tmux, starts } = await boardWithStub();
    const repository = tempFolder('tabline-repo-');
    execFileSync('git', ['init', '-q', repository]);
    const subfolder = join(repository, 'packages', 'web');
    mkdirSync(subfolder, { recursive: true });
    writeTranscripts(projects, [{ id: historicId, cwd: subfolder }]);
    const first = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    const { cardId, target } = first.body as { cardId: number; target: string };
    expect((await server.api('GET', `/api/cards/${String(cardId)}`)).body).toMatchObject({
      project: { path: repository },
    });
    await waitFor(() => starts().length === 1);
    tmux.run(['kill-session', '-t', `=${target}`]);
    setSessionState(server.seed, historicId, 'ended');
    const again = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      resume: historicId,
    });
    expect(again.status).toBe(201);
    await waitFor(() => starts().length === 2);
    expect(starts()).toEqual([
      `${subfolder} --resume ${historicId}`,
      `${subfolder} --resume ${historicId}`,
    ]);
  });

  it('makes a card in the project of the session folder and resumes the session there', async () => {
    const { server, projects, seen } = await boardWithStub();
    const cwd = tempFolder('tabline-cwd-');
    writeTranscripts(projects, [
      { id: historicId, cwd, records: [{ type: 'ai-title', aiTitle: 'Old work' }] },
    ]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response.status).toBe(201);
    const body = response.body as { cardId: number; target: string; sessionId: string };
    expect(body).toMatchObject({ sessionId: historicId, target: expect.any(String) as string });
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').trim() !== '');
    expect(readFileSync(seen, 'utf8').trim()).toBe(`${cwd} --resume ${historicId}`);
    expect(getSession(server.seed, historicId).cwd).toBe(cwd);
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
    writeTranscripts(projects, [{ id: historicId, cwd: tempFolder('tabline-cwd-') }]);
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
    const cwd = join(tempFolder('tabline-cwd-'), 'removed');
    writeTranscripts(projects, [{ id: historicId, cwd }]);
    const response = await server.api('POST', `/api/sessions/${historicId}/resume`, {});
    expect(response).toEqual({
      status: 409,
      body: { error: `Folder ${cwd} does not exist` },
    });
    expect(listProjects(server.seed)).toEqual([]);
  });
});
