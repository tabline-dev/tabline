import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  createCard,
  ensureProject,
  getSession,
  recordSession,
  recordStop,
  setSessionState,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { liveTargets, tmuxAvailable } from '../src/tmux.ts';
import { startTestServer, type TestServerOptions } from './harness.ts';
import { claudeEntry, type TestProcesses, testProcesses, testUserId } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const otherSessionId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

async function withProjectCard(env?: NodeJS.ProcessEnv, options: TestServerOptions = {}) {
  const folder = tempFolder('tabline-sessions-api-');
  const server = await startTestServer(env === undefined ? options : { ...options, env });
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

  it.each([
    ['not a list', '--model opus', 'claudeArgs must be a list of strings'],
    ['a list with a number', ['--model', 5], 'claudeArgs must be a list of strings'],
    [
      'the resume flag the board manages',
      ['--resume', sessionId],
      'The board resumes and continues sessions itself; remove --resume',
    ],
    [
      'the continue flag the board manages',
      ['-c'],
      'The board resumes and continues sessions itself; remove -c',
    ],
    [
      'short flags with continue among them',
      ['-pc'],
      'Print mode answers once and exits, so a board session cannot use it; remove -pc',
    ],
    [
      'a double dash',
      ['--model', 'opus', '--'],
      'The board adds its own flags after these, so -- cannot end them; remove --',
    ],
    [
      'print mode',
      ['-p'],
      'Print mode answers once and exits, so a board session cannot use it; remove -p',
    ],
    [
      'a first prompt',
      ['--model', 'opus', 'fix the login bug'],
      'A first prompt belongs in the session, not its launch arguments; remove "fix the login bug"',
    ],
    [
      'an argument with a line break',
      ['a\nb'],
      'A Claude argument cannot contain a line break or a NUL character',
    ],
    [
      'more arguments than allowed',
      Array.from({ length: 65 }, () => 'x'),
      'Give at most 64 Claude arguments',
    ],
    [
      'an argument that is too long',
      ['x'.repeat(4097)],
      'Each Claude argument must be at most 4096 characters',
    ],
  ])(
    'refuses Claude arguments that are %s before starting anything',
    async (_name, claudeArgs, error) => {
      const { server, cardId } = await withProjectCard({ PATH: '/nonexistent' });
      const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
        claudeArgs,
      });
      expect(response).toEqual({ status: 400, body: { error } });
    },
  );

  it('refuses Claude arguments given with a session to resume', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    const response = await setup.server.api('POST', `/api/cards/${String(setup.cardId)}/sessions`, {
      resume: sessionId,
      claudeArgs: ['--model', 'opus'],
    });
    expect(response).toEqual({
      status: 400,
      body: {
        error: 'claudeArgs apply only to a new session; change them in the session settings',
      },
    });
  });
});

type FakeProcesses = TestProcesses;

const claudePid = 4242;
const runningClaude = claudeEntry('--resume');

function fakeProcesses(
  entry: ReturnType<typeof claudeEntry> | null,
  exitsOnTerm = true,
): FakeProcesses {
  return testProcesses({
    fixed: new Map(entry === null ? [] : [[claudePid, entry]]),
    exitsOnTerm,
  });
}

function outsideTmux(
  setup: Awaited<ReturnType<typeof withProjectCard>>,
  pid: number | null,
  tmuxTarget: string | null = null,
) {
  recordSession(setup.server.seed, {
    id: sessionId,
    projectId: setup.projectId,
    tmuxTarget,
    tmuxSocket: tmuxTarget === null ? null : '/tmp/sock',
    tmuxServerPid: null,
    cardIdHint: setup.cardId,
    claudePid: pid,
  });
}

const movePath = `/api/sessions/${sessionId}/move`;

describe('POST /api/sessions/:id/move without tmux', () => {
  it('refuses a session id that is not a Claude session id', async () => {
    const server = await startTestServer();
    expect((await server.api('POST', '/api/sessions/not-a-uuid/move', {})).status).toBe(400);
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const server = await startTestServer();
    expect((await server.api('POST', movePath, {})).status).toBe(404);
  });

  it('answers 409 for a session that already runs in tmux, stopping nothing', async () => {
    const processes = fakeProcesses(runningClaude);
    const setup = await withProjectCard(undefined, { claudeProcesses: processes });
    outsideTmux(setup, claudePid, '%3');
    expect((await setup.server.api('POST', movePath, {})).status).toBe(409);
    expect(processes.terminated).toEqual([]);
  });

  it('says the board needs tmux and leaves the original running when tmux is missing', async () => {
    const processes = fakeProcesses(runningClaude);
    const setup = await withProjectCard({ PATH: '/nonexistent' }, { claudeProcesses: processes });
    outsideTmux(setup, claudePid);
    const response = await setup.server.api('POST', movePath, {});
    expect(response).toEqual({
      status: 409,
      body: { error: 'The board needs tmux to start sessions; install it and restart the board' },
    });
    expect(processes.terminated).toEqual([]);
  });
});

describe.skipIf(!tmuxAvailable())('POST /api/sessions/:id/move with tmux', () => {
  async function movable(processes: FakeProcesses, options: TestServerOptions = {}) {
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const claude = fakeClaude(`echo "$TABLINE_CARD_ID $*" > "${seen}"; sleep 30`);
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    const setup = await withProjectCard(env, { ...options, claudeProcesses: processes });
    return { ...setup, tmux, seen };
  }

  it('stops the original Claude Code and resumes the session in tmux with its card', async () => {
    const processes = fakeProcesses(runningClaude);
    const setup = await movable(processes);
    outsideTmux(setup, claudePid);
    const response = await setup.server.api('POST', movePath, {});
    expect(response.status).toBe(201);
    const target = (response.body as { target: string }).target;
    expect(liveTargets(setup.tmux)?.targets.has(target)).toBe(true);
    expect(processes.terminated).toEqual([claudePid]);
    await waitFor(() => existsSync(setup.seen) && readFileSync(setup.seen, 'utf8').trim() !== '');
    expect(readFileSync(setup.seen, 'utf8').trim()).toBe(
      `${String(setup.cardId)} --resume ${sessionId}`,
    );
  });

  it('moves a session into tmux in the folder it started in', async () => {
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const claude = fakeClaude(`echo "$PWD $*" > "${seen}"; sleep 30`);
    const { env } = privateTmux({ TABLINE_CLAUDE: claude });
    const setup = await withProjectCard(env, { claudeProcesses: fakeProcesses(null) });
    const subfolder = join(setup.folder, 'packages', 'web');
    mkdirSync(subfolder, { recursive: true });
    recordSession(setup.server.seed, {
      id: sessionId,
      projectId: setup.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: setup.cardId,
      claudePid: claudePid,
      cwd: subfolder,
    });
    expect((await setup.server.api('POST', movePath, {})).status).toBe(201);
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').trim() !== '');
    expect(readFileSync(seen, 'utf8').trim()).toBe(`${subfolder} --resume ${sessionId}`);
  });

  it('resumes at once when the recorded process is already gone', async () => {
    const processes = fakeProcesses(null);
    const setup = await movable(processes);
    outsideTmux(setup, claudePid);
    expect((await setup.server.api('POST', movePath, {})).status).toBe(201);
    expect(processes.terminated).toEqual([]);
  });

  it('resumes at once a session recorded before process ids were', async () => {
    const processes = fakeProcesses(runningClaude);
    const setup = await movable(processes);
    outsideTmux(setup, null);
    expect((await setup.server.api('POST', movePath, {})).status).toBe(201);
    expect(processes.terminated).toEqual([]);
  });

  it('answers 409 and starts nothing when the recorded process is not Claude Code', async () => {
    const processes = fakeProcesses({
      userId: testUserId,
      parentId: 1,
      commandLine: ['vim'],
      stopped: false,
    });
    const setup = await movable(processes);
    outsideTmux(setup, claudePid);
    const response = await setup.server.api('POST', movePath, {});
    expect(response.status).toBe(409);
    expect(processes.terminated).toEqual([]);
    expect(liveTargets(setup.tmux)?.targets.size ?? 0).toBe(0);
  });

  it('answers 409 and starts nothing when Claude Code does not exit in time', async () => {
    const processes = fakeProcesses(runningClaude, false);
    const setup = await movable(processes, { claudeStopTimeoutMs: 100 });
    outsideTmux(setup, claudePid);
    const response = await setup.server.api('POST', movePath, {});
    expect(response.status).toBe(409);
    expect((response.body as { error: string }).error).toContain('did not exit');
    expect(processes.terminated).toEqual([claudePid]);
    expect(liveTargets(setup.tmux)?.targets.size ?? 0).toBe(0);
  });
});

describe('POST /api/sessions/:id/seen', () => {
  it('marks the reply of a done session seen, so its tab drops the ready check', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    recordStop(setup.server.seed, sessionId, 'All tests pass');
    const response = await setup.server.api('POST', `/api/sessions/${sessionId}/seen`, {});
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ state: 'idle', lastMessage: 'All tests pass' });
    expect(getSession(setup.server.seed, sessionId).state).toBe('idle');
  });

  it('leaves a working session working', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    setSessionState(setup.server.seed, sessionId, 'working');
    const response = await setup.server.api('POST', `/api/sessions/${sessionId}/seen`, {});
    expect(response.body).toMatchObject({ state: 'working' });
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const server = await startTestServer();
    const response = await server.api('POST', `/api/sessions/${sessionId}/seen`, {});
    expect(response.status).toBe(404);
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

  it('gives the full path of the project and the session title', async () => {
    const setup = await withProjectCard();
    recordSession(setup.server.seed, {
      id: sessionId,
      projectId: setup.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
      title: { text: 'Трекер для агент-сессий', kind: 'ai-title' },
    });
    const response = await setup.server.api('GET', '/api/sessions');
    expect(response.body).toMatchObject([
      { session: { title: 'Трекер для агент-сессий' }, projectPath: setup.folder },
    ]);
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
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const claude = fakeClaude(`echo "$TABLINE_CARD_ID $PWD $*" > "${seen}"; sleep 30`);
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    const { server, folder, cardId } = await withProjectCard(env);
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {});
    expect(response.status).toBe(201);
    const target = (response.body as { target: string }).target;
    expect(target).toMatch(/^tabline-[0-9a-f]{8}$/);
    expect(liveTargets(tmux)?.targets.has(target)).toBe(true);
    await waitFor(() => existsSync(seen));
    expect(readFileSync(seen, 'utf8').trim()).toBe(`${String(cardId)} ${folder}`);
  });

  it('passes each Claude argument verbatim to claude and runs nothing a shell would', async () => {
    const seenFolder = tempFolder('tabline-seen-');
    const seen = join(seenFolder, 'seen');
    const claude = fakeClaude(
      `printf '%s\\n' "$TABLINE_CLAUDE_ARGS" "$@" > "${seen}.part"; mv "${seen}.part" "${seen}"; sleep 30`,
    );
    const { env } = privateTmux({ TABLINE_CLAUDE: claude });
    const { server, cardId, folder } = await withProjectCard(env);
    const pwned = join(folder, 'pwned');
    const awkward = `it's "two words" $(touch ${pwned}) \`touch ${pwned}\`; touch ${pwned} #{session_name} ~ *;`;
    const claudeArgs = ['--append-system-prompt', awkward, '--model', 'opus', '--add-dir', ''];
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      claudeArgs,
    });
    expect(response.status).toBe(201);
    await waitFor(() => existsSync(seen));
    const [argsEnv = '', ...args] = readFileSync(seen, 'utf8').split('\n').slice(0, -1);
    expect(args).toEqual(claudeArgs);
    expect(JSON.parse(argsEnv)).toEqual(claudeArgs);
    expect(existsSync(pwned)).toBe(false);
  });

  it('resumes a session of the card', async () => {
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const claude = fakeClaude(`echo "$*" > "${seen}"; sleep 30`);
    const { env } = privateTmux({ TABLINE_CLAUDE: claude });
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

  it('starts a new run of the session it resumes, so steps sent before read as not taken', async () => {
    const claude = fakeClaude('sleep 30');
    const { env } = privateTmux({ TABLINE_CLAUDE: claude });
    const setup = await withProjectCard(env);
    sessionOf(setup, sessionId, setup.cardId);
    const earlier = '2026-01-01T00:00:00.000Z';
    setup.server.seed
      .prepare('UPDATE session SET run_started_at = ? WHERE id = ?')
      .run(earlier, sessionId);
    const response = await setup.server.api('POST', `/api/cards/${String(setup.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(201);
    expect(getSession(setup.server.seed, sessionId).runStartedAt > earlier).toBe(true);
  });

  it('refuses to start a session in a project folder that no longer exists', async () => {
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const setup = await withProjectCard(env);
    rmSync(setup.folder, { recursive: true });
    const response = await setup.server.api(
      'POST',
      `/api/cards/${String(setup.cardId)}/sessions`,
      {},
    );
    expect(response).toEqual({
      status: 409,
      body: { error: `Folder ${setup.folder} does not exist`, stages: ['claude'] },
    });
  });

  it('answers 409 for a project folder whose name tmux cannot pass', async () => {
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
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
    const { env } = privateTmux({ TABLINE_CLAUDE: claude });
    const { server, cardId } = await withProjectCard(env);
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {});
    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: expect.stringContaining(`${claude} exited as soon as it started`) as unknown,
      stages: ['claude'],
    });
  });
});

describe('PUT /api/sessions/:id/icon', () => {
  it('gives the session the emoji and shows it in the session list and on its card', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    const response = await setup.server.api('PUT', `/api/sessions/${sessionId}/icon`, {
      icon: '🧪',
    });
    expect(response).toMatchObject({ status: 200, body: { id: sessionId, icon: '🧪' } });
    expect((await setup.server.api('GET', '/api/sessions')).body).toMatchObject([
      { session: { id: sessionId, icon: '🧪' } },
    ]);
    expect((await setup.server.api('GET', '/api/cards')).body).toMatchObject([
      { latestSession: { icon: '🧪' } },
    ]);
  });

  it('removes the icon when given null', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    await setup.server.api('PUT', `/api/sessions/${sessionId}/icon`, { icon: '🧪' });
    const response = await setup.server.api('PUT', `/api/sessions/${sessionId}/icon`, {
      icon: null,
    });
    expect(response).toMatchObject({ status: 200, body: { icon: null } });
  });

  it.each([
    ['text that is not an emoji', 'ab'],
    ['two emoji', '🚀🧪'],
    ['an emoji longer than 16 UTF-16 units', '👩‍👩‍👧‍👦🏽🏽🏽'],
  ])('refuses %s and keeps the icon', async (_name, icon) => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    await setup.server.api('PUT', `/api/sessions/${sessionId}/icon`, { icon: '🧪' });
    const response = await setup.server.api('PUT', `/api/sessions/${sessionId}/icon`, { icon });
    expect(response).toMatchObject({
      status: 400,
      body: { error: 'A session icon must be a single emoji or an uploaded photo' },
    });
    expect((await setup.server.api('GET', '/api/sessions')).body).toMatchObject([
      { session: { icon: '🧪' } },
    ]);
  });

  it('refuses an icon that is neither text nor null', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    const response = await setup.server.api('PUT', `/api/sessions/${sessionId}/icon`, {
      icon: 7,
    });
    expect(response).toMatchObject({
      status: 400,
      body: { error: 'icon must be a string or null' },
    });
  });

  it('answers 404 for a session that does not exist', async () => {
    const { server } = await withProjectCard();
    const response = await server.api('PUT', `/api/sessions/${sessionId}/icon`, { icon: '🧪' });
    expect(response.status).toBe(404);
  });
});

describe('PUT /api/sessions/:id/claude-args', () => {
  it('stores the arguments the next start of the session uses', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    const response = await setup.server.api('PUT', `/api/sessions/${sessionId}/claude-args`, {
      claudeArgs: ['--model', 'opus', '--append-system-prompt', 'two words'],
    });
    expect(response).toMatchObject({
      status: 200,
      body: {
        id: sessionId,
        claudeArgs: ['--model', 'opus', '--append-system-prompt', 'two words'],
      },
    });
    expect((await setup.server.api('GET', '/api/sessions')).body).toMatchObject([
      { session: { claudeArgs: ['--model', 'opus', '--append-system-prompt', 'two words'] } },
    ]);
  });

  it('clears the arguments when given an empty list', async () => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    await setup.server.api('PUT', `/api/sessions/${sessionId}/claude-args`, {
      claudeArgs: ['--model', 'opus'],
    });
    const response = await setup.server.api('PUT', `/api/sessions/${sessionId}/claude-args`, {
      claudeArgs: [],
    });
    expect(response).toMatchObject({ status: 200, body: { claudeArgs: [] } });
  });

  it.each([
    ['missing', undefined, 'claudeArgs must be a list of strings'],
    [
      'the session id flag',
      ['--session-id=x'],
      'The board resumes and continues sessions itself; remove --session-id',
    ],
    [
      'a NUL character',
      ['a\u0000b'],
      'A Claude argument cannot contain a line break or a NUL character',
    ],
  ])('refuses arguments with %s and keeps the stored ones', async (_name, claudeArgs, error) => {
    const setup = await withProjectCard();
    sessionOf(setup, sessionId, setup.cardId);
    await setup.server.api('PUT', `/api/sessions/${sessionId}/claude-args`, {
      claudeArgs: ['--model', 'opus'],
    });
    const response = await setup.server.api(
      'PUT',
      `/api/sessions/${sessionId}/claude-args`,
      claudeArgs === undefined ? {} : { claudeArgs },
    );
    expect(response).toEqual({ status: 400, body: { error } });
    expect((await setup.server.api('GET', '/api/sessions')).body).toMatchObject([
      { session: { claudeArgs: ['--model', 'opus'] } },
    ]);
  });

  it('answers 404 for a session that does not exist', async () => {
    const { server } = await withProjectCard();
    const response = await server.api('PUT', `/api/sessions/${sessionId}/claude-args`, {
      claudeArgs: [],
    });
    expect(response.status).toBe(404);
  });
});
