import { getSession, recordSession, recordStop, setSessionState } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { liveTargets, type Tmux, tmuxAvailable } from '../src/tmux.ts';
import { startTestServer, type TestServerOptions } from './harness.ts';
import { claudeEntry, type TestProcesses, testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const laterSessionId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const originalPid = 4242;

interface Board {
  readonly server: Awaited<ReturnType<typeof startTestServer>>;
  readonly tmux: Tmux;
  readonly stub: string;
  readonly processes: TestProcesses;
  readonly projectId: number;
  readonly cardId: number;
  readonly folder: string;
}

async function boardWithCard(
  setup: {
    readonly fixed?: ReadonlyMap<number, ReturnType<typeof claudeEntry>>;
    readonly exitsOnTerm?: boolean;
    readonly splitsArguments?: boolean;
    readonly options?: TestServerOptions;
  } = {},
): Promise<Board> {
  const stub = fakeClaude('sleep 30');
  const { tmux, env } = privateTmux({ TABLINE_CLAUDE: stub });
  const processes = testProcesses({
    stubs: [stub],
    ...(setup.fixed === undefined ? {} : { fixed: setup.fixed }),
    ...(setup.exitsOnTerm === undefined ? {} : { exitsOnTerm: setup.exitsOnTerm }),
    ...(setup.splitsArguments === undefined ? {} : { splitsArguments: setup.splitsArguments }),
  });
  const folder = tempFolder('tabline-copies-');
  const server = await startTestServer({ ...setup.options, env, claudeProcesses: processes });
  const project = await server.api('POST', '/api/projects', { path: folder });
  const projectId = (project.body as { id: number }).id;
  const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  const cardId = (card.body as { card: { id: number } }).card.id;
  return { server, tmux, stub, processes, projectId, cardId, folder };
}

function recordOutside(board: Board, id: string, claudePid: number | null): void {
  recordSession(board.server.seed, {
    id,
    projectId: board.projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: board.cardId,
    claudePid,
  });
}

function sessionNames(tmux: Tmux): string[] {
  if (liveTargets(tmux)?.pid === 0) return [];
  return tmux
    .run(['list-sessions', '-F', '#{session_name}'])
    .split('\n')
    .filter((name) => name !== '');
}

function paneOf(tmux: Tmux, sessionName: string): { paneId: string; pid: number } {
  const [paneId, pid] = tmux
    .run(['display-message', '-p', '-t', `=${sessionName}:`, '#{pane_id}\t#{pane_pid}'])
    .trim()
    .split('\t');
  return { paneId: paneId ?? '', pid: Number(pid) };
}

async function runningCopy(
  board: Board,
  sessionName: string,
  args: readonly string[],
  env: readonly string[] = [],
) {
  board.tmux.run([
    'new-session',
    '-d',
    '-s',
    sessionName,
    ...env.flatMap((entry) => ['-e', entry]),
    '--',
    board.stub,
    ...args,
  ]);
  const pane = paneOf(board.tmux, sessionName);
  await waitFor(() => board.processes.read(pane.pid) !== null);
  return pane;
}

const resumePath = (board: Board) => `/api/cards/${String(board.cardId)}/sessions`;
const movePath = `/api/sessions/${sessionId}/move`;
const copiesPath = `/api/sessions/${sessionId}/copies`;
const keepPath = `/api/sessions/${sessionId}/keep`;

describe.skipIf(!tmuxAvailable())('one live copy per session', () => {
  it('launches once for two resume requests that arrive together', async () => {
    const board = await boardWithCard();
    recordOutside(board, sessionId, null);
    setSessionState(board.server.seed, sessionId, 'ended');
    const responses = await Promise.all([
      board.server.api('POST', resumePath(board), { resume: sessionId }),
      board.server.api('POST', resumePath(board), { resume: sessionId }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(sessionNames(board.tmux)).toHaveLength(1);
    expect(responses.map((response) => response.body)).toEqual([
      { target: expect.any(String) as string, sessionId },
      { target: expect.any(String) as string, sessionId },
    ]);
  });

  it('records the target, socket and process of a resumed session right after the launch', async () => {
    const board = await boardWithCard();
    recordOutside(board, sessionId, null);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(getSession(board.server.seed, sessionId)).toMatchObject({
      state: 'idle',
      tmuxTarget: target,
      tmuxSocket: board.tmux.socketPath,
      claudePid: paneOf(board.tmux, target).pid,
    });
  });

  it('attaches to a pane that already resumes the session instead of launching', async () => {
    const board = await boardWithCard();
    recordOutside(board, sessionId, null);
    setSessionState(board.server.seed, sessionId, 'ended');
    const pane = await runningCopy(board, 'work', ['--resume', sessionId]);
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    expect(response).toEqual({ status: 200, body: { target: pane.paneId, sessionId } });
    expect(sessionNames(board.tmux)).toEqual(['work']);
    expect(getSession(board.server.seed, sessionId)).toMatchObject({
      state: 'idle',
      tmuxTarget: pane.paneId,
      tmuxSocket: board.tmux.socketPath,
      claudePid: pane.pid,
    });
  });

  it('finds a copy on another tmux socket the tracker has seen sessions on', async () => {
    const board = await boardWithCard();
    const other = privateTmux();
    other.tmux.run(['new-session', '-d', '-s', 'own', '--', board.stub, '--resume', sessionId]);
    const pane = paneOf(other.tmux, 'own');
    await waitFor(() => board.processes.read(pane.pid) !== null);
    recordSession(board.server.seed, {
      id: laterSessionId,
      projectId: board.projectId,
      tmuxTarget: pane.paneId,
      tmuxSocket: other.tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    recordOutside(board, sessionId, null);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    expect(response).toEqual({ status: 200, body: { target: pane.paneId, sessionId } });
    expect(getSession(board.server.seed, sessionId).tmuxSocket).toBe(other.tmux.socketPath);
    expect(sessionNames(board.tmux)).toEqual([]);
  });

  it('moves once for two move requests that arrive together', async () => {
    const board = await boardWithCard({ fixed: new Map([[originalPid, claudeEntry()]]) });
    recordOutside(board, sessionId, originalPid);
    const responses = await Promise.all([
      board.server.api('POST', movePath, {}),
      board.server.api('POST', movePath, {}),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(board.processes.terminated).toEqual([originalPid]);
    expect(sessionNames(board.tmux)).toHaveLength(1);
  });

  it('attaches a move to a pane that already resumes the session, stopping nothing', async () => {
    const board = await boardWithCard({ fixed: new Map([[originalPid, claudeEntry()]]) });
    recordOutside(board, sessionId, originalPid);
    const pane = await runningCopy(board, 'work', ['--resume', sessionId]);
    const response = await board.server.api('POST', movePath, {});
    expect(response).toEqual({ status: 200, body: { target: pane.paneId, sessionId } });
    expect(board.processes.terminated).toEqual([]);
    expect(sessionNames(board.tmux)).toEqual(['work']);
  });

  it('refuses to move an ended session and stops nothing', async () => {
    const board = await boardWithCard({ fixed: new Map([[originalPid, claudeEntry()]]) });
    recordOutside(board, sessionId, originalPid);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', movePath, {});
    expect(response.status).toBe(409);
    expect(board.processes.terminated).toEqual([]);
    expect(sessionNames(board.tmux)).toEqual([]);
  });

  it('never stops a process that another session was seen with later', async () => {
    const board = await boardWithCard({ fixed: new Map([[originalPid, claudeEntry()]]) });
    recordOutside(board, sessionId, originalPid);
    recordOutside(board, laterSessionId, originalPid);
    const response = await board.server.api('POST', movePath, {});
    expect(response.status).toBe(201);
    expect(board.processes.terminated).toEqual([]);
  });

  it('never counts or stops a process that went on to another session', async () => {
    const switchedPid = 4343;
    const board = await boardWithCard({
      fixed: new Map([
        [originalPid, claudeEntry()],
        [switchedPid, claudeEntry('--resume', sessionId)],
      ]),
    });
    recordOutside(board, sessionId, originalPid);
    recordOutside(board, laterSessionId, switchedPid);
    const { copies } = (await board.server.api('GET', copiesPath)).body as {
      copies: { pid: number }[];
    };
    expect(copies.map((copy) => copy.pid)).toEqual([originalPid]);
    expect((await board.server.api('POST', movePath, {})).status).toBe(201);
    expect(board.processes.terminated).toEqual([originalPid]);
  });

  it('never counts a process another session recorded, even when this session was active after it', async () => {
    const switchedPid = 4343;
    const board = await boardWithCard({
      fixed: new Map([
        [originalPid, claudeEntry()],
        [switchedPid, claudeEntry('--resume', sessionId)],
      ]),
    });
    recordOutside(board, laterSessionId, switchedPid);
    recordOutside(board, sessionId, originalPid);
    recordStop(board.server.seed, sessionId, 'still going');
    const { copies } = (await board.server.api('GET', copiesPath)).body as {
      copies: { pid: number }[];
    };
    expect(copies.map((copy) => copy.pid)).toEqual([originalPid]);
    expect((await board.server.api('POST', movePath, {})).status).toBe(201);
    expect(board.processes.terminated).toEqual([originalPid]);
  });

  it('refuses Resume here while the session runs in a Claude Code it can identify', async () => {
    const board = await boardWithCard({ fixed: new Map([[originalPid, claudeEntry()]]) });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    expect(response).toEqual({
      status: 409,
      body: {
        error: `Claude Code (process ${String(originalPid)}) still runs this session; move it here instead`,
        reason: 'running-elsewhere',
      },
    });
    expect(sessionNames(board.tmux)).toEqual([]);
    expect(board.processes.terminated).toEqual([]);
  });

  it('allows Resume here when the recorded process cannot be identified as Claude Code', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, { ...claudeEntry(), commandLine: ['vim'] }]]),
    });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    expect(response.status).toBe(201);
  });

  it('tells the board when a move stops at a process it cannot identify', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, { ...claudeEntry(), commandLine: ['vim'] }]]),
    });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', movePath, {});
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ reason: 'unidentified-process' });
  });

  it('launches instead of attaching when the recorded pane no longer runs the session', async () => {
    const board = await boardWithCard();
    board.tmux.run(['new-session', '-d', '-s', 'shell', 'sleep 30']);
    const shell = paneOf(board.tmux, 'shell');
    recordSession(board.server.seed, {
      id: sessionId,
      projectId: board.projectId,
      tmuxTarget: shell.paneId,
      tmuxSocket: board.tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: board.cardId,
    });
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    expect(response.status).toBe(201);
    expect((response.body as { target: string }).target).toMatch(/^tabline-[0-9a-f]{8}$/);
    expect(sessionNames(board.tmux)).toHaveLength(2);
  });

  it('stops every copy outside tmux that resumes the session before moving it', async () => {
    const strayPid = 4343;
    const board = await boardWithCard({
      fixed: new Map([
        [originalPid, claudeEntry()],
        [strayPid, claudeEntry('--resume', sessionId)],
      ]),
    });
    recordOutside(board, sessionId, originalPid);
    expect((await board.server.api('POST', movePath, {})).status).toBe(201);
    expect([...board.processes.terminated].sort()).toEqual([originalPid, strayPid]);
  });

  it('names the configured wait when the original does not exit', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, claudeEntry()]]),
      exitsOnTerm: false,
      options: { claudeStopTimeoutMs: 100 },
    });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', movePath, {});
    expect(response.body).toEqual({
      error: `Claude Code (process ${String(originalPid)}) did not exit within 0.1 seconds; close it in its terminal`,
      reason: 'still-running',
    });
  });

  it('starts one session for a card when Start arrives twice', async () => {
    const board = await boardWithCard();
    const responses = await Promise.all([
      board.server.api('POST', resumePath(board), {}),
      board.server.api('POST', resumePath(board), {}),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(sessionNames(board.tmux)).toHaveLength(1);
    const [first, second] = responses.map(
      (response) => response.body as { target: string; sessionId: string | null },
    );
    expect(first?.target).toBe(second?.target);
    expect(first?.sessionId).toBe(second?.sessionId);
  });

  it('attaches Start to the board pane already running Claude Code for the card', async () => {
    const board = await boardWithCard();
    await runningCopy(board, 'tabline-00c0ffee', [], [`TABLINE_CARD_ID=${String(board.cardId)}`]);
    const response = await board.server.api('POST', resumePath(board), {});
    expect(response).toEqual({
      status: 200,
      body: { target: 'tabline-00c0ffee', sessionId: null },
    });
    expect(sessionNames(board.tmux)).toEqual(['tabline-00c0ffee']);
  });

  it('refuses Start while Claude Code for the card runs in a tmux the board cannot show', async () => {
    const board = await boardWithCard();
    const pane = await runningCopy(board, 'work', [], [`TABLINE_CARD_ID=${String(board.cardId)}`]);
    const response = await board.server.api('POST', resumePath(board), {});
    expect(response).toEqual({
      status: 409,
      body: {
        error: `Claude Code for this card already runs (process ${String(pane.pid)}); continue it there`,
      },
    });
    expect(sessionNames(board.tmux)).toEqual(['work']);
  });
});

describe.skipIf(!tmuxAvailable())('copies of a session', () => {
  async function twoCopies() {
    const board = await boardWithCard();
    recordOutside(board, sessionId, null);
    const launched = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const boardTarget = (launched.body as { target: string }).target;
    const boardPane = paneOf(board.tmux, boardTarget);
    await waitFor(() => board.processes.read(boardPane.pid) !== null);
    const strayPane = await runningCopy(board, 'work', ['--resume', sessionId]);
    return { board, boardPane, strayPane };
  }

  it('lists every live copy and marks the one the board shows', async () => {
    const { board, boardPane, strayPane } = await twoCopies();
    const response = await board.server.api('GET', copiesPath);
    expect(response.status).toBe(200);
    const { copies } = response.body as {
      copies: { pid: number; target: string | null; shown: boolean }[];
    };
    expect([...copies].sort((left, right) => left.pid - right.pid)).toEqual(
      [
        { pid: boardPane.pid, target: boardPane.paneId, shown: true },
        { pid: strayPane.pid, target: strayPane.paneId, shown: false },
      ].sort((left, right) => left.pid - right.pid),
    );
  });

  it('counts a recorded Claude Code outside tmux that is still alive as a copy', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, claudeEntry('--resume', sessionId)]]),
    });
    recordOutside(board, sessionId, originalPid);
    const { copies } = (await board.server.api('GET', copiesPath)).body as {
      copies: { pid: number; target: string | null; shown: boolean }[];
    };
    expect(copies).toEqual([{ pid: originalPid, target: null, shown: false }]);
  });

  it('keeps the copy the board shows and stops only the others', async () => {
    const { board, strayPane } = await twoCopies();
    const response = await board.server.api('POST', keepPath, {});
    expect(response).toEqual({ status: 200, body: { stopped: [strayPane.pid], refused: [] } });
    expect(board.processes.terminated).toEqual([strayPane.pid]);
  });

  it('reports a copy that does not exit in time and sends it nothing more', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, claudeEntry('--resume', sessionId)]]),
      exitsOnTerm: false,
      options: { claudeStopTimeoutMs: 100 },
    });
    const shown = await runningCopy(board, 'tabline-0000aaaa', ['--resume', sessionId]);
    recordSession(board.server.seed, {
      id: sessionId,
      projectId: board.projectId,
      tmuxTarget: shown.paneId,
      tmuxSocket: board.tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: board.cardId,
      claudePid: shown.pid,
    });
    const response = await board.server.api('POST', keepPath, {});
    expect(response).toEqual({
      status: 200,
      body: { stopped: [], refused: [{ pid: originalPid, reason: 'still-running' }] },
    });
    expect(board.processes.terminated).toEqual([originalPid]);
  });

  it('refuses to keep a copy when the board shows none of them', async () => {
    const board = await boardWithCard();
    recordOutside(board, sessionId, null);
    await runningCopy(board, 'work', ['--resume', sessionId]);
    const response = await board.server.api('POST', keepPath, {});
    expect(response.status).toBe(409);
    expect(board.processes.terminated).toEqual([]);
  });
});

function startCommandOf(tmux: Tmux, sessionName: string): string {
  return tmux
    .run(['display-message', '-p', '-t', `=${sessionName}:`, '#{pane_start_command}'])
    .trim();
}

function recordWithArgs(board: Board, claudeArgs: readonly string[], tmuxTarget: string | null) {
  recordSession(board.server.seed, {
    id: sessionId,
    projectId: board.projectId,
    tmuxTarget,
    tmuxSocket: tmuxTarget === null ? null : board.tmux.socketPath,
    tmuxServerPid: null,
    cardIdHint: board.cardId,
    claudeArgs,
  });
}

async function deadBoardPane(board: Board, sessionName: string): Promise<void> {
  board.tmux.run(['new-session', '-d', '-s', sessionName, '--', 'sleep', '0.3']);
  board.tmux.run(['set-option', '-w', '-t', `=${sessionName}:`, 'remain-on-exit', 'on']);
  await waitFor(
    () =>
      board.tmux.run(['display-message', '-p', '-t', `=${sessionName}:`, '#{pane_dead}']).trim() ===
      '1',
  );
}

describe.skipIf(!tmuxAvailable())('sessions that keep their launch arguments', () => {
  it('resumes an ended session with the Claude arguments it was launched with', async () => {
    const board = await boardWithCard();
    recordWithArgs(board, ['--channels', 'plugin:telegram@claude-plugins-official'], null);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toContain(
      `--resume ${sessionId} --channels plugin:telegram@claude-plugins-official`,
    );
    expect(
      board.tmux.run(['show-environment', '-t', `=${target}`, 'TABLINE_CLAUDE_ARGS']).trim(),
    ).toBe('TABLINE_CLAUDE_ARGS=["--channels","plugin:telegram@claude-plugins-official"]');
  });

  it('moves a session into the board with the Claude arguments it was launched with', async () => {
    const board = await boardWithCard();
    recordWithArgs(board, ['--channels', 'x'], null);
    const response = await board.server.api('POST', movePath, {});
    expect(response.status).toBe(201);
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toContain(`--resume ${sessionId} --channels x`);
  });

  it('resumes a session with no known arguments with none', async () => {
    const board = await boardWithCard();
    recordOutside(board, sessionId, null);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toMatch(new RegExp(`--resume ${sessionId}$`));
  });

  it('does not count a dead pane kept by remain-on-exit as a live copy and resumes anew', async () => {
    const board = await boardWithCard();
    await deadBoardPane(board, 'tabline-0a1b2c3d');
    recordWithArgs(board, ['--channels', 'x'], 'tabline-0a1b2c3d');
    setSessionState(board.server.seed, sessionId, 'ended');
    expect((await board.server.api('GET', copiesPath)).body).toEqual({ copies: [] });
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    expect(response.status).toBe(201);
    const target = (response.body as { target: string }).target;
    expect(target).not.toBe('tabline-0a1b2c3d');
    expect(startCommandOf(board.tmux, target)).toContain(`--resume ${sessionId} --channels x`);
  });

  it('closes the dead board pane of the session once Resume has launched a new one', async () => {
    const board = await boardWithCard();
    await deadBoardPane(board, 'tabline-0a1b2c3d');
    recordWithArgs(board, [], 'tabline-0a1b2c3d');
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(sessionNames(board.tmux)).toEqual([target]);
  });

  it('closes the dead board pane when the hooks recorded it by its pane id', async () => {
    const board = await boardWithCard();
    await deadBoardPane(board, 'tabline-0a1b2c3d');
    const paneId = board.tmux
      .run(['display-message', '-p', '-t', '=tabline-0a1b2c3d:', '#{pane_id}'])
      .trim();
    recordWithArgs(board, [], paneId);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(sessionNames(board.tmux)).toEqual([target]);
  });

  it('leaves a dead pane alone when the tmux server has restarted since it was recorded', async () => {
    const board = await boardWithCard();
    await deadBoardPane(board, 'tabline-0a1b2c3d');
    const paneId = board.tmux
      .run(['display-message', '-p', '-t', '=tabline-0a1b2c3d:', '#{pane_id}'])
      .trim();
    recordSession(board.server.seed, {
      id: sessionId,
      projectId: board.projectId,
      tmuxTarget: paneId,
      tmuxSocket: board.tmux.socketPath,
      tmuxServerPid: 1,
      cardIdHint: board.cardId,
    });
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(sessionNames(board.tmux).sort()).toEqual([target, 'tabline-0a1b2c3d'].sort());
  });

  it('leaves a dead pane alone when it is not a session the board named', async () => {
    const board = await boardWithCard();
    await deadBoardPane(board, 'work');
    const paneId = board.tmux.run(['display-message', '-p', '-t', '=work:', '#{pane_id}']).trim();
    recordWithArgs(board, [], paneId);
    setSessionState(board.server.seed, sessionId, 'ended');
    const response = await board.server.api('POST', resumePath(board), { resume: sessionId });
    const target = (response.body as { target: string }).target;
    expect(sessionNames(board.tmux).sort()).toEqual([target, 'work'].sort());
  });
});

describe.skipIf(!tmuxAvailable())('moving a session started outside the tracker', () => {
  it('relaunches it with the known flags its original Claude ran with and remembers them', async () => {
    const board = await boardWithCard({
      fixed: new Map([
        [originalPid, claudeEntry('--channels', 'plugin:telegram@x', '--resume', sessionId)],
      ]),
    });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', movePath, {});
    expect(response.status).toBe(201);
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toContain(
      `--resume ${sessionId} --channels plugin:telegram@x`,
    );
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual([
      '--channels',
      'plugin:telegram@x',
    ]);
  });

  it('relaunches with no flags and remembers none when the original had an argument it does not know', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, claudeEntry('--channels', 'x', 'fix the bug')]]),
    });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', movePath, {});
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toMatch(new RegExp(`--resume ${sessionId}$`));
    expect(getSession(board.server.seed, sessionId).claudeArgs).toBeNull();
  });

  it('keeps the remembered arguments over those of the original process', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, claudeEntry('--model', 'b')]]),
    });
    recordSession(board.server.seed, {
      id: sessionId,
      projectId: board.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: board.cardId,
      claudePid: originalPid,
      claudeArgs: ['--model', 'a'],
    });
    const response = await board.server.api('POST', movePath, {});
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toContain(`--resume ${sessionId} --model a`);
  });

  it('reads no flags where the process listing splits arguments at spaces', async () => {
    const board = await boardWithCard({
      fixed: new Map([[originalPid, claudeEntry('--channels', 'x')]]),
      splitsArguments: true,
    });
    recordOutside(board, sessionId, originalPid);
    const response = await board.server.api('POST', movePath, {});
    const target = (response.body as { target: string }).target;
    expect(startCommandOf(board.tmux, target)).toMatch(new RegExp(`--resume ${sessionId}$`));
    expect(getSession(board.server.seed, sessionId).claudeArgs).toBeNull();
  });
});
