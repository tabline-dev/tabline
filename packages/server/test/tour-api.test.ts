import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { getSession, listPlanItems, listSpaces, type Session } from '@tracker/core';
import type { CardView } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import type { ProcessEntry, ProcessTable } from '../src/claude-process.ts';
import { tmuxAvailable } from '../src/tmux.ts';
import { seeingTourSessionsAsClaude, tourProgramPath } from '../src/tour.ts';
import { isolatedEnv, startTestServer } from './harness.ts';
import { testProcesses } from './process-harness.ts';
import { privateTmux, waitFor } from './tmux-harness.ts';

interface TourAnswer {
  readonly welcomeDismissed: boolean;
  readonly demo: { readonly spaceId: number; readonly cardId: number } | null;
}

describe('the welcome of the tour', () => {
  it('waits to be shown on a new board', async () => {
    const server = await startTestServer();
    expect(await server.api('GET', '/api/tour')).toEqual({
      status: 200,
      body: { welcomeDismissed: false, demo: null },
    });
  });

  it('stays dismissed on the board once someone asks not to see it again', async () => {
    const server = await startTestServer();
    expect(await server.api('PUT', '/api/tour/welcome', { dismissed: true })).toEqual({
      status: 200,
      body: { welcomeDismissed: true, demo: null },
    });
    expect((await server.api('GET', '/api/tour')).body).toEqual({
      welcomeDismissed: true,
      demo: null,
    });
  });

  it('refuses a dismissal that is not true or false', async () => {
    const server = await startTestServer();
    expect((await server.api('PUT', '/api/tour/welcome', { dismissed: 'yes' })).status).toBe(400);
  });
});

function entryOf(...commandLine: string[]): ProcessEntry {
  return { userId: 1000, parentId: 1, commandLine, stopped: false };
}

function tableOf(entries: ReadonlyMap<number, ProcessEntry>): ProcessTable {
  return {
    userId: 1000,
    list: () => [...entries.keys()],
    read: (pid) => entries.get(pid) ?? null,
    environmentOf: () => [],
    terminate: () => undefined,
    continueProcess: () => undefined,
  };
}

describe('the process table of the board', () => {
  it('sees the tour stand-in as the Claude Code of its session and leaves other programs alone', () => {
    const table = seeingTourSessionsAsClaude(
      tableOf(
        new Map([
          [10, entryOf('/usr/bin/node', tourProgramPath, 'session-id')],
          [11, entryOf('/usr/bin/node', '/elsewhere/tour-session.ts')],
          [12, entryOf('claude', '--resume', 'abc')],
        ]),
      ),
    );
    expect(table.read(10)?.commandLine).toEqual(['claude']);
    expect(table.read(11)?.commandLine).toEqual(['/usr/bin/node', '/elsewhere/tour-session.ts']);
    expect(table.read(12)?.commandLine).toEqual(['claude', '--resume', 'abc']);
    expect(table.read(13)).toBeNull();
  });
});

async function boardForTheTour() {
  const { tmux, env } = privateTmux({ TRK_CLAUDE: '/nonexistent/claude' });
  const server = await startTestServer({
    env: { ...isolatedEnv(), ...env },
    claudeProcesses: testProcesses({ stubs: [tourProgramPath] }),
  });
  const startDemo = async () => {
    const answer = await server.api('POST', '/api/tour/demo');
    expect(answer.status).toBe(201);
    const { demo } = answer.body as TourAnswer;
    if (demo === null) throw new Error('The tour made no demo');
    return demo;
  };
  const viewOf = async (cardId: number) =>
    (await server.api('GET', `/api/cards/${String(cardId)}`)).body as CardView;
  const liveSessionOf = async (cardId: number): Promise<Session> => {
    const session = (await viewOf(cardId)).sessions.find(
      (candidate) => candidate.state !== 'ended',
    );
    if (session === undefined) throw new Error('The demo card has no live session');
    return session;
  };
  const paneText = (session: Session) =>
    tmux.run(['capture-pane', '-p', '-t', `=${session.tmuxTarget ?? ''}:`]);
  return { server, tmux, startDemo, viewOf, liveSessionOf, paneText };
}

describe.skipIf(!tmuxAvailable())('the tour demo', () => {
  it('makes a Tour space on a folder of the board, with a card and a live stand-in session', async () => {
    const { server, startDemo, viewOf, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const folder = realpathSync(join(server.home, 'tour'));
    expect(listSpaces(server.seed)).toEqual([
      expect.objectContaining({ id: demo.spaceId, name: 'Tour', folders: [folder] }),
    ]);
    expect((await viewOf(demo.cardId)).card.title).toBe('Try the tracker');
    const session = await liveSessionOf(demo.cardId);
    expect(session.cwd).toBe(folder);
    await waitFor(() => paneText(session).includes('Demo session'), 8000);
    expect((await server.api('GET', '/api/tour')).body).toEqual({
      welcomeDismissed: false,
      demo: { spaceId: demo.spaceId, cardId: demo.cardId },
    });
  });

  it('reuses the demo and its running session when the tour starts again', async () => {
    const { server, startDemo, liveSessionOf } = await boardForTheTour();
    const first = await startDemo();
    const session = await liveSessionOf(first.cardId);
    expect(await startDemo()).toEqual(first);
    const sessions = (await server.api('GET', `/api/cards/${String(first.cardId)}`))
      .body as CardView;
    expect(sessions.sessions.map((candidate) => candidate.id)).toEqual([session.id]);
  });

  it('works on a step sent to it, then checks the step off on the card', async () => {
    const { server, startDemo, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const session = await liveSessionOf(demo.cardId);
    await waitFor(() => paneText(session).includes('Demo session'), 8000);
    const step = listPlanItems(server.seed, demo.cardId).find(
      (item) => !item.done && item.startedAt === null,
    );
    if (step === undefined) throw new Error('The demo card has no open step');
    const sent = await server.api('POST', `/api/cards/${String(demo.cardId)}/send`, {
      itemIds: [step.id],
    });
    expect(sent).toEqual({ status: 200, body: { queued: false } });
    await waitFor(() => paneText(session).includes(`Working on: ${step.text}`), 8000);
    const stepNow = () =>
      listPlanItems(server.seed, demo.cardId).find((item) => item.id === step.id);
    await waitFor(() => stepNow()?.startedAt != null, 8000);
    await waitFor(() => stepNow()?.done === true, 10_000);
    expect(getSession(server.seed, session.id).state).toBe('done');
  }, 20_000);

  it('answers what someone types with a canned line', async () => {
    const { tmux, startDemo, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const session = await liveSessionOf(demo.cardId);
    await waitFor(() => paneText(session).includes('Demo session'), 8000);
    tmux.run(['send-keys', '-t', `=${session.tmuxTarget ?? ''}:`, '-l', 'hello there']);
    tmux.run(['send-keys', '-t', `=${session.tmuxTarget ?? ''}:`, 'Enter']);
    await waitFor(() => paneText(session).includes('stand-in for Claude'), 8000);
  });

  it('starts the stand-in again, never Claude, when its card asks for a session', async () => {
    const { server, tmux, startDemo, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const first = await liveSessionOf(demo.cardId);
    tmux.run(['kill-session', '-t', `=${first.tmuxTarget ?? ''}`]);
    server.seed.prepare("UPDATE session SET state = 'ended' WHERE id = ?").run(first.id);
    const resumed = await server.api('POST', `/api/cards/${String(demo.cardId)}/sessions`, {
      resume: first.id,
    });
    expect(resumed.status).toBe(201);
    const second = await liveSessionOf(demo.cardId);
    expect(second.id).not.toBe(first.id);
    await waitFor(() => paneText(second).includes('Demo session'), 8000);
  });

  it('refuses a Telegram bot and a proxy restart for the stand-in, and keeps it running', async () => {
    const { server, startDemo, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const session = await liveSessionOf(demo.cardId);
    const base = `/api/sessions/${session.id}`;
    for (const path of [`${base}/telegram/connect`, `${base}/proxy/restart`]) {
      const refused = await server.api('POST', path);
      expect({ path, status: refused.status }).toEqual({ path, status: 409 });
      expect((refused.body as { reason?: string }).reason).toBe('tour-session');
    }
    await waitFor(() => paneText(session).includes('Demo session'), 8000);
  });

  it('removes the demo session, card, space and folder, and keeps the welcome choice', async () => {
    const { server, tmux, startDemo, liveSessionOf } = await boardForTheTour();
    await server.api('PUT', '/api/tour/welcome', { dismissed: true });
    const demo = await startDemo();
    const session = await liveSessionOf(demo.cardId);
    const removed = await server.api('DELETE', '/api/tour/demo');
    expect(removed).toEqual({ status: 200, body: { welcomeDismissed: true, demo: null } });
    expect(() => tmux.run(['has-session', '-t', `=${session.tmuxTarget ?? ''}`])).toThrow();
    expect((await server.api('GET', `/api/cards/${String(demo.cardId)}`)).status).toBe(404);
    expect(listSpaces(server.seed)).toEqual([]);
    expect(existsSync(join(server.home, 'tour'))).toBe(false);
  });
});
