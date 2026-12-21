import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  attachSessionToCard,
  createCard,
  ensureProject,
  getSession,
  setSessionState,
} from '@tracker/core';
import { tmuxAvailable } from '@tracker/server';
import { describe, expect, it } from 'vitest';
import { startTestServer, tempHome } from '../../server/test/harness.ts';
import { testProcesses } from '../../server/test/process-harness.ts';
import { tempFolder } from '../../server/test/temp-folder.ts';
import { privateTmux, recordingProgram, waitFor } from '../../server/test/tmux-harness.ts';
import { hookInput } from './hook-fixtures.ts';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const sessionA = '1a2b3c4d-1a2b-4c3d-8e8f-0a1b2c3d4e5f';
const sessionB = '5c6d7e8f-1a2b-4c3d-9e8f-0a1b2c3d4e5f';

describe.skipIf(!tmuxAvailable())('a hook run by hand from inside another Claude session', () => {
  it('records no pane or Claude process for its session, so the board sends nothing there', async () => {
    const claudeOfA = recordingProgram({ keepsShell: true });
    const { tmux, env } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'work', '--', claudeOfA.program]);
    await waitFor(claudeOfA.ready);
    const paneOfA = tmux.run(['list-panes', '-a', '-F', '#{pane_id}']).trim();
    const tmuxServerPid = tmux.run(['display-message', '-p', '#{pid}']).trim();
    const home = tempHome();
    const project = tempFolder('tabline-foreign-hook-');
    const server = await startTestServer({
      home,
      env,
      claudeProcesses: testProcesses({ stubs: [claudeOfA.program] }),
    });
    const card = createCard(server.seed, {
      projectId: ensureProject(server.seed, project).id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    const envFile = join(tempFolder('tabline-foreign-env-'), 'claude-env');
    writeFileSync(envFile, '');
    const hook = spawnSync(process.execPath, [mainPath, 'hook', 'session-start'], {
      cwd: project,
      input: hookInput('session-start-startup', { session_id: sessionB, cwd: project }),
      encoding: 'utf8',
      env: {
        PATH: process.env['PATH'],
        TABLINE_HOME: home,
        CLAUDE_CODE_SESSION_ID: sessionA,
        CLAUDE_PID: String(claudeOfA.pid()),
        TMUX: `${tmux.socketPath},${tmuxServerPid},0`,
        TMUX_PANE: paneOfA,
        CLAUDE_ENV_FILE: envFile,
      },
    });
    expect(hook.status).toBe(0);
    expect(readFileSync(envFile, 'utf8')).toBe('');
    attachSessionToCard(server.seed, sessionB, card.id);
    setSessionState(server.seed, sessionB, 'asking');
    expect(getSession(server.seed, sessionB)).toMatchObject({
      claudePid: null,
      tmuxTarget: null,
      tmuxSocket: null,
    });
    const sent = await server.api('POST', `/api/cards/${String(card.id)}/send`, {});
    expect(sent.status).toBe(409);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(claudeOfA.received()).toBe('');
  });
});
