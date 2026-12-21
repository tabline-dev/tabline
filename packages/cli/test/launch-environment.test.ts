import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCard, ensureProject, getSession, SessionNotFound } from '@tracker/core';
import { tmuxAvailable } from '@tracker/server';
import { describe, expect, it } from 'vitest';
import { startTestServer, tempHome } from '../../server/test/harness.ts';
import { tempFolder } from '../../server/test/temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from '../../server/test/tmux-harness.ts';
import { hookInput } from './hook-fixtures.ts';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const sessionId = '5c6d7e8f-1a2b-4c3d-9e8f-0a1b2c3d4e5f';

function claudeRunningSessionStartHook(cwd: string): string {
  const input = hookInput('session-start-startup', { session_id: sessionId, cwd });
  return fakeClaude(
    `printf '%s' '${input}' | CLAUDE_PID=$$ '${process.execPath}' '${mainPath}' hook session-start; exec sleep 30`,
  );
}

function recordedSession(seed: Parameters<typeof getSession>[0]) {
  try {
    return getSession(seed, sessionId);
  } catch (error) {
    if (error instanceof SessionNotFound) return null;
    throw error;
  }
}

describe.skipIf(!tmuxAvailable())(
  'a session the board starts from inside another tmux pane',
  () => {
    it('records the board tmux socket and its own pane, not the pane or session the board runs in', async () => {
      const home = tempHome();
      const project = tempFolder('tabline-launch-env-');
      const outerSocket = join(tempFolder('tabline-outer-tmux-'), 'default');
      const { tmux, env } = privateTmux({
        TABLINE_HOME: home,
        TMUX: `${outerSocket},4242,0`,
        TMUX_PANE: '%10',
        CLAUDE_CODE_SESSION_ID: 'outer-session',
        CLAUDE_PID: '4242',
        TABLINE_CLAUDE: claudeRunningSessionStartHook(project),
      });
      const server = await startTestServer({ home, env });
      const card = createCard(server.seed, {
        projectId: ensureProject(server.seed, project).id,
        title: 'Fix login',
        createdBy: 'user',
      });
      const started = await server.api('POST', `/api/cards/${String(card.id)}/sessions`, {});
      expect(started.status).toBe(201);
      await waitFor(() => recordedSession(server.seed)?.tmuxSocket != null, 8000);
      const paneId = tmux.run(['list-panes', '-a', '-F', '#{pane_id}']).trim();
      expect(recordedSession(server.seed)).toMatchObject({
        tmuxSocket: tmux.socketPath,
        tmuxTarget: paneId,
        cardId: card.id,
      });
    });
  },
);
