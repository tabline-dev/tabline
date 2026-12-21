import {
  createCard,
  ensureProject,
  listPlanItems,
  recordSession,
  type SessionState,
  setSessionState,
} from '@tracker/core';
import type { ProcessTable } from '../src/claude-process.ts';
import { startTestServer } from './harness.ts';
import { testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { privateTmux, type RecordingProgram, recordingProgram, waitFor } from './tmux-harness.ts';

export const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
export const sessionName = 'tabline-0a1b2c3d';
const pasteStart = '\u001b[200~';
const pasteEnd = '\u001b[201~';

export interface SessionInTmux {
  readonly state?: SessionState;
  readonly recorder?: RecordingProgram;
  readonly programArgs?: readonly string[];
  readonly claudePidOf?: (programPid: number) => number | null;
  readonly claudeProcesses?: ProcessTable;
  readonly resumeCheckMs?: number;
}

export async function boardWithSessionInTmux(setup: SessionInTmux = {}) {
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
    ...(setup.resumeCheckMs === undefined ? {} : { resumeCheckMs: setup.resumeCheckMs }),
    claudeProcesses: setup.claudeProcesses ?? testProcesses({ stubs: [recorder.program] }),
  });
  const card = createCard(server.seed, {
    projectId: ensureProject(server.seed, tempFolder('tabline-send-')).id,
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
  setSessionState(server.seed, sessionId, setup.state ?? 'done');
  const stepId = (text: string) =>
    listPlanItems(server.seed, card.id).find((item) => item.text === text)?.id ?? 0;
  const sendPath = `/api/cards/${String(card.id)}/send`;
  const pasted = (text: string) => `${pasteStart}${text.replaceAll('\n', '\r')}${pasteEnd}\r`;
  return { server, tmux, cardId: card.id, recorder, stepId, sendPath, pasted };
}
