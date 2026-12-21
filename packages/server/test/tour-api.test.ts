import { existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addPlanItem,
  addPlanList,
  getCard,
  getSession,
  listPlanItems,
  listSpaces,
  recordSession,
  type Session,
} from '@tracker/core';
import type { CardView } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { newBoardSessionName, tmuxAvailable } from '../src/tmux.ts';
import { tourProgramPath } from '../src/tour-program.ts';
import { isolatedEnv, startTestServer } from './harness.ts';
import { testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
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

async function boardForTheTour() {
  const { tmux, env } = privateTmux({ TABLINE_CLAUDE: '/nonexistent/claude' });
  const server = await startTestServer({
    env: { ...isolatedEnv(), ...env },
    claudeProcesses: testProcesses({ unchanged: [tourProgramPath] }),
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
  const linkRealSession = (cardId: number) => {
    const name = newBoardSessionName();
    tmux.run(['new-session', '-d', '-s', name, 'sleep', '600']);
    const [serverPid = '', panePid = ''] = tmux
      .run(['display-message', '-p', '-t', `=${name}:`, '#{pid}\t#{pane_pid}'])
      .trim()
      .split('\t');
    recordSession(server.seed, {
      id: 'real-claude',
      projectId: getCard(server.seed, cardId).projectId,
      tmuxTarget: name,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: Number(serverPid),
      cardIdHint: cardId,
      claudePid: Number(panePid),
    });
    return name;
  };
  return { server, tmux, startDemo, viewOf, liveSessionOf, paneText, linkRealSession };
}

describe.skipIf(!tmuxAvailable())('the tour demo', () => {
  it('is started and then removed when both are asked for at once, leaving no session behind', async () => {
    const { server, tmux } = await boardForTheTour();
    const [started, removed] = await Promise.all([
      server.api('POST', '/api/tour/demo'),
      server.api('DELETE', '/api/tour/demo'),
    ]);
    expect([started.status, removed.status]).toEqual([201, 200]);
    expect(removed.body).toMatchObject({ demo: null });
    expect(() => tmux.run(['list-sessions'])).toThrow();
  });

  it('makes a Tour space on a folder of the board, with a card and a live stand-in session', async () => {
    const { server, startDemo, viewOf, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const folder = realpathSync(join(server.home, 'tour'));
    expect(listSpaces(server.seed)).toEqual([
      expect.objectContaining({ id: demo.spaceId, name: 'Tour', folders: [folder] }),
    ]);
    expect((await viewOf(demo.cardId)).card.title).toBe('Try Tabline');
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
    await waitFor(() => getSession(server.seed, session.id).state === 'done', 8000);
  }, 20_000);

  it('works on a step of the list the message names, not the step with that number in another list', async () => {
    const { server, startDemo, liveSessionOf, paneText } = await boardForTheTour();
    const demo = await startDemo();
    const session = await liveSessionOf(demo.cardId);
    await waitFor(() => paneText(session).includes('Demo session'), 8000);
    const ideas = addPlanList(server.seed, demo.cardId, 'Later ideas');
    const idea = addPlanItem(server.seed, demo.cardId, 'Try dark mode', 'user', {
      listId: ideas.id,
    });
    const mainBefore = listPlanItems(server.seed, demo.cardId).filter(
      (item) => item.listId !== ideas.id,
    );
    const sent = await server.api('POST', `/api/cards/${String(demo.cardId)}/send`, {
      itemIds: [idea.id],
    });
    expect(sent.status).toBe(200);
    await waitFor(() => paneText(session).includes('Working on: Try dark mode'), 8000);
    const ideaNow = () =>
      listPlanItems(server.seed, demo.cardId).find((item) => item.id === idea.id);
    await waitFor(() => ideaNow()?.done === true, 10_000);
    expect(
      listPlanItems(server.seed, demo.cardId)
        .filter((item) => item.listId !== ideas.id)
        .map((item) => [item.id, item.done]),
    ).toEqual(mainBefore.map((item) => [item.id, item.done]));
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

  it('leaves a real session linked to the demo card running when the demo is removed', async () => {
    const { server, tmux, startDemo, linkRealSession } = await boardForTheTour();
    const demo = await startDemo();
    const name = linkRealSession(demo.cardId);
    const connect = await server.api('POST', '/api/sessions/real-claude/telegram/connect');
    expect((connect.body as { reason?: string }).reason).not.toBe('tour-session');
    expect((await server.api('DELETE', '/api/tour/demo')).status).toBe(200);
    expect(() => tmux.run(['has-session', '-t', `=${name}`])).not.toThrow();
    expect(getSession(server.seed, 'real-claude').cardId).toBeNull();
  });

  it('refuses to remove a tour folder that is a link to another folder', async () => {
    const { server, startDemo } = await boardForTheTour();
    const elsewhere = tempFolder('tabline-tour-elsewhere-');
    mkdirSync(elsewhere, { recursive: true });
    writeFileSync(join(elsewhere, 'keep.txt'), 'keep');
    symlinkSync(elsewhere, join(server.home, 'tour'));
    await startDemo();
    const removed = await server.api('DELETE', '/api/tour/demo');
    expect(removed.status).toBe(409);
    expect(existsSync(join(elsewhere, 'keep.txt'))).toBe(true);
  });
});
