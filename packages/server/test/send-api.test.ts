import { existsSync, readFileSync } from 'node:fs';
import {
  addPlanItem,
  createCard,
  ensureProject,
  errorLogPath,
  getCard,
  listPlanItems,
  recordSession,
  type SessionState,
  setPlanItemDone,
  setSessionState,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { type ProcessTable, procProcessTable } from '../src/claude-process.ts';
import { tmuxAvailable } from '../src/tmux.ts';
import { startTestServer } from './harness.ts';
import { testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import {
  fakeClaude,
  privateTmux,
  type RecordingProgram,
  recordingProgram,
  waitFor,
} from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const laterSessionId = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const sessionName = 'trk-0a1b2c3d';
const pasteStart = '\u001b[200~';
const pasteEnd = '\u001b[201~';

interface SessionInTmux {
  readonly state?: SessionState;
  readonly recorder?: RecordingProgram;
  readonly programArgs?: readonly string[];
  readonly claudePidOf?: (programPid: number) => number | null;
  readonly claudeProcesses?: ProcessTable;
}

async function boardWithSessionInTmux(setup: SessionInTmux = {}) {
  const recorder = setup.recorder ?? recordingProgram({ keepsShell: true });
  const { tmux, env } = privateTmux();
  tmux.run([
    'new-session',
    '-d',
    '-s',
    sessionName,
    '--',
    recorder.program,
    ...(setup.programArgs ?? []),
  ]);
  await waitFor(recorder.ready);
  const serverPid = Number(tmux.run(['display-message', '-p', '#{pid}']).trim());
  const server = await startTestServer({
    env,
    autoSendBatchMs: 100,
    claudeProcesses: setup.claudeProcesses ?? testProcesses({ stubs: [recorder.program] }),
  });
  const card = createCard(server.seed, {
    projectId: ensureProject(server.seed, tempFolder('trk-send-')).id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Reproduce', 'Patch', 'Ship'],
  });
  recordSession(server.seed, {
    id: sessionId,
    projectId: card.projectId,
    tmuxTarget: sessionName,
    tmuxSocket: tmux.socketPath,
    tmuxServerPid: serverPid,
    cardIdHint: card.id,
    claudePid: (setup.claudePidOf ?? ((programPid) => programPid))(recorder.pid()),
  });
  setSessionState(server.seed, sessionId, setup.state ?? 'waiting_for_you');
  const stepId = (text: string) =>
    listPlanItems(server.seed, card.id).find((item) => item.text === text)?.id ?? 0;
  const sendPath = `/api/cards/${String(card.id)}/send`;
  const pasted = (text: string) => `${pasteStart}${text.replaceAll('\n', '\r')}${pasteEnd}\r`;
  return { server, cardId: card.id, recorder, stepId, sendPath, pasted };
}

describe.skipIf(!tmuxAvailable())('POST /api/cards/:id/send', () => {
  it('pastes every open step into the session and presses Enter', async () => {
    const { server, cardId, recorder, sendPath, pasted } = await boardWithSessionInTmux();
    setPlanItemDone(server.seed, cardId, 1, true, 'user');
    const response = await server.api('POST', sendPath, { itemIds: [] });
    expect(response).toEqual({ status: 200, body: { queued: false } });
    const expected = pasted(
      `Work on the open steps of tracker card #${String(cardId)}, in order, and keep the card current:\n2. Patch\n3. Ship\nRun \`trk plan start <n>\` when you begin a step and \`trk plan check <n>\` when it is done.`,
    );
    await waitFor(() => recorder.received() === expected);
  });

  it('pastes one chosen step with its number and text', async () => {
    const { server, cardId, recorder, stepId, sendPath, pasted } = await boardWithSessionInTmux();
    await server.api('POST', sendPath, { itemIds: [stepId('Patch')] });
    const expected = pasted(
      `Work on step 2 of tracker card #${String(cardId)} and keep the card current: Patch\nRun \`trk plan start <n>\` when you begin a step and \`trk plan check <n>\` when it is done.`,
    );
    await waitFor(() => recorder.received() === expected);
  });

  it('says the message waits in the queue of a working session', async () => {
    const { server, stepId, sendPath } = await boardWithSessionInTmux({ state: 'working' });
    const response = await server.api('POST', sendPath, { itemIds: [stepId('Patch')] });
    expect(response).toEqual({ status: 200, body: { queued: true } });
  });

  it('marks no step as started when it sends', async () => {
    const { server, cardId, sendPath } = await boardWithSessionInTmux();
    await server.api('POST', sendPath, {});
    expect(listPlanItems(server.seed, cardId).every((item) => item.startedAt === null)).toBe(true);
  });

  it('refuses a step the card does not have', async () => {
    const { server, sendPath } = await boardWithSessionInTmux();
    expect((await server.api('POST', sendPath, { itemIds: [999] })).status).toBe(404);
  });

  it('refuses a step that is already done', async () => {
    const { server, cardId, stepId, sendPath } = await boardWithSessionInTmux();
    setPlanItemDone(server.seed, cardId, 1, true, 'user');
    expect((await server.api('POST', sendPath, { itemIds: [stepId('Reproduce')] })).status).toBe(
      409,
    );
  });

  it('refuses item ids that are not a list of positive integers', async () => {
    const { server, sendPath } = await boardWithSessionInTmux();
    expect((await server.api('POST', sendPath, { itemIds: ['2'] })).status).toBe(400);
    expect((await server.api('POST', sendPath, { itemIds: 2 })).status).toBe(400);
  });

  it('sends to the live session when a later session of the card has ended', async () => {
    const { server, cardId, recorder, stepId, sendPath, pasted } = await boardWithSessionInTmux();
    recordSession(server.seed, {
      id: laterSessionId,
      projectId: getCard(server.seed, cardId).projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: cardId,
    });
    server.seed
      .prepare("UPDATE session SET started_at = '2999-01-01T00:00:00.000Z' WHERE id = ?")
      .run(laterSessionId);
    setSessionState(server.seed, laterSessionId, 'ended');
    expect((await server.api('POST', sendPath, { itemIds: [stepId('Ship')] })).status).toBe(200);
    const expected = pasted(
      `Work on step 3 of tracker card #${String(cardId)} and keep the card current: Ship\nRun \`trk plan start <n>\` when you begin a step and \`trk plan check <n>\` when it is done.`,
    );
    await waitFor(() => recorder.received() === expected);
  });

  it('refuses when the session has ended', async () => {
    const { server, sendPath } = await boardWithSessionInTmux({ state: 'ended' });
    expect(await server.api('POST', sendPath, {})).toEqual({
      status: 409,
      body: { error: 'Start or open the session first', reason: 'no-live-session' },
    });
  });

  it('sends a step the user adds when the card sends new steps by itself', async () => {
    const { server, cardId, recorder, pasted } = await boardWithSessionInTmux({ state: 'idle' });
    const patch = await server.api('PATCH', `/api/cards/${String(cardId)}`, { autoSend: true });
    expect((patch.body as { card: { autoSend: boolean } }).card.autoSend).toBe(true);
    await server.api('POST', `/api/cards/${String(cardId)}/items`, { text: 'Deploy' });
    const expected = pasted(
      `Work on step 4 of tracker card #${String(cardId)} and keep the card current: Deploy\nRun \`trk plan start <n>\` when you begin a step and \`trk plan check <n>\` when it is done.`,
    );
    await waitFor(() => recorder.received() === expected, 5000);
  });

  it('sends a step added from another connection once the working session waits', async () => {
    const { server, cardId, recorder, pasted } = await boardWithSessionInTmux({ state: 'working' });
    await server.api('PATCH', `/api/cards/${String(cardId)}`, { autoSend: true });
    addPlanItem(server.seed, cardId, 'Deploy');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(recorder.received()).toBe('');
    setSessionState(server.seed, sessionId, 'waiting_for_you');
    const expected = pasted(
      `Work on step 4 of tracker card #${String(cardId)} and keep the card current: Deploy\nRun \`trk plan start <n>\` when you begin a step and \`trk plan check <n>\` when it is done.`,
    );
    await waitFor(() => recorder.received() === expected, 5000);
    expect(getCard(server.seed, cardId).autoSend).toBe(true);
  });
});

describe.skipIf(!tmuxAvailable())('sending only into the pane of the session itself', () => {
  const refusal = {
    status: 409,
    body: {
      error: 'The session pane runs another program, so nothing was sent',
      reason: 'pane-not-session',
    },
  };

  function settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 300));
  }

  it('refuses and pastes nothing when the pane runs a process other than the session Claude', async () => {
    const { server, recorder, sendPath } = await boardWithSessionInTmux({
      claudePidOf: () => process.pid,
    });
    expect(await server.api('POST', sendPath, {})).toEqual(refusal);
    await settle();
    expect(recorder.received()).toBe('');
  });

  it('refuses when the recorded Claude process is another program running in the pane', async () => {
    const { server, recorder, sendPath } = await boardWithSessionInTmux({
      claudeProcesses: procProcessTable(),
    });
    expect(await server.api('POST', sendPath, {})).toEqual(refusal);
    await settle();
    expect(recorder.received()).toBe('');
  });

  it('refuses when the recorded Claude process has since been seen in another session', async () => {
    const { server, cardId, recorder, sendPath } = await boardWithSessionInTmux();
    recordSession(server.seed, {
      id: laterSessionId,
      projectId: getCard(server.seed, cardId).projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
      claudePid: recorder.pid(),
    });
    expect(await server.api('POST', sendPath, {})).toEqual(refusal);
    await settle();
    expect(recorder.received()).toBe('');
  });

  it('refuses when the session has no Claude process on record and none of its Claude runs in the pane', async () => {
    const { server, recorder, sendPath } = await boardWithSessionInTmux({
      claudePidOf: () => null,
    });
    expect(await server.api('POST', sendPath, {})).toEqual(refusal);
    await settle();
    expect(recorder.received()).toBe('');
  });

  it('pastes nothing into a pane of another tmux server that a hook run outside the session recorded', async () => {
    const outer = recordingProgram();
    const outerTmux = privateTmux();
    outerTmux.tmux.run(['new-session', '-d', '-s', 'work', '--', outer.program]);
    await waitFor(outer.ready);
    const { server, recorder, sendPath } = await boardWithSessionInTmux();
    const outerPane = outerTmux.tmux.run(['list-panes', '-a', '-F', '#{pane_id}']).trim();
    const outerServerPid = Number(outerTmux.tmux.run(['display-message', '-p', '#{pid}']).trim());
    server.seed
      .prepare(
        'UPDATE session SET tmux_target = ?, tmux_socket = ?, tmux_server_pid = ? WHERE id = ?',
      )
      .run(outerPane, outerTmux.tmux.socketPath, outerServerPid, sessionId);
    expect(await server.api('POST', sendPath, {})).toEqual(refusal);
    await settle();
    expect(outer.received()).toBe('');
    expect(recorder.received()).toBe('');
  });

  it('sends to a session whose Claude runs as a child of the pane shell', async () => {
    const recorder = recordingProgram({ keepsShell: true });
    const shell = fakeClaude(`'${recorder.program}'; exit 0`);
    const { tmux, env } = privateTmux();
    tmux.run(['new-session', '-d', '-s', sessionName, '--', shell]);
    await waitFor(recorder.ready);
    const server = await startTestServer({
      env,
      claudeProcesses: testProcesses({ stubs: [recorder.program] }),
    });
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, tempFolder('trk-send-')).id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    recordSession(server.seed, {
      id: sessionId,
      projectId: card.projectId,
      tmuxTarget: sessionName,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: Number(tmux.run(['display-message', '-p', '#{pid}']).trim()),
      cardIdHint: card.id,
      claudePid: recorder.pid(),
    });
    setSessionState(server.seed, sessionId, 'waiting_for_you');
    const response = await server.api('POST', `/api/cards/${String(card.id)}/send`, {});
    expect(response.status).toBe(200);
    await waitFor(() => recorder.received().endsWith('\r'));
  });

  it('sends to a pane whose Claude resumed the session when no Claude process is on record', async () => {
    const recorder = recordingProgram({ keepsShell: true });
    const { server, sendPath } = await boardWithSessionInTmux({
      recorder,
      programArgs: ['--resume', sessionId],
      claudePidOf: () => null,
      claudeProcesses: testProcesses({ stubs: [recorder.program] }),
    });
    expect((await server.api('POST', sendPath, {})).status).toBe(200);
    await waitFor(() => recorder.received().endsWith('\r'));
  });

  it('does not send new steps by itself into a pane that runs another program', async () => {
    const { server, cardId, recorder } = await boardWithSessionInTmux({
      state: 'idle',
      claudePidOf: () => process.pid,
    });
    await server.api('PATCH', `/api/cards/${String(cardId)}`, { autoSend: true });
    await server.api('POST', `/api/cards/${String(cardId)}/items`, { text: 'Deploy' });
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(recorder.received()).toBe('');
  });

  it('logs each refused automatic send to the error log', async () => {
    const { server, cardId } = await boardWithSessionInTmux({
      state: 'idle',
      claudePidOf: () => process.pid,
    });
    await server.api('PATCH', `/api/cards/${String(cardId)}`, { autoSend: true });
    await server.api('POST', `/api/cards/${String(cardId)}/items`, { text: 'Deploy' });
    const logged = () =>
      existsSync(errorLogPath(server.home))
        ? readFileSync(errorLogPath(server.home), 'utf8').trim().split('\n')
        : [];
    await waitFor(() => logged().length > 0, 3000);
    expect(logged()[0]).toContain(
      `could not send new steps of card #${String(cardId)}: the session pane runs another program`,
    );
  });
});

describe('POST /api/cards/:id/send without a session', () => {
  it('refuses when the card has no session', async () => {
    const server = await startTestServer();
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, tempFolder('trk-send-')).id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    const response = await server.api('POST', `/api/cards/${String(card.id)}/send`, {});
    expect(response.status).toBe(409);
  });

  it('answers 404 for a card that does not exist', async () => {
    const server = await startTestServer();
    expect((await server.api('POST', '/api/cards/99/send', {})).status).toBe(404);
  });
});

describe('PATCH /api/cards/:id autoSend', () => {
  it('refuses a value that is not true or false', async () => {
    const server = await startTestServer();
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, tempFolder('trk-send-')).id,
      title: 'Fix login',
      createdBy: 'user',
    });
    const response = await server.api('PATCH', `/api/cards/${String(card.id)}`, {
      autoSend: 'yes',
    });
    expect(response.status).toBe(400);
  });
});
