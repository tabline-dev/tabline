import type { LaunchStage } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  startSession: vi.fn(),
  getLaunchStages: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const {
  cardLaunchOf,
  dismissCardLaunch,
  forgetCardLaunches,
  launchCardSession,
  listenToCardLaunched,
  retryCardLaunch,
  stageRowsOf,
  subscribeToCardLaunches,
} = await import('../src/workbench/card-launches.ts');
const { forgetCardLaunch, pendingLaunchOf } = await import('../src/workbench/pending-launches.ts');

function heldStart() {
  let finish: (value: { target: string; sessionId: null }) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  client.startSession.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }),
  );
  return {
    finish: (target: string) => {
      finish({ target, sessionId: null });
    },
    fail,
  };
}

const request = { claudeArgs: ['--model', 'opus'], profileId: 3, telegramBot: true };

describe('the launch of a new card session', () => {
  beforeEach(() => {
    forgetCardLaunches();
    forgetCardLaunch(7);
    client.startSession.mockReset();
    client.getLaunchStages.mockReset();
    client.getLaunchStages.mockResolvedValue({ stages: [] });
  });

  afterEach(() => {
    forgetCardLaunches();
  });

  it('starts the session with the arguments and profile chosen', async () => {
    client.startSession.mockResolvedValue({ target: 'tabline-7', sessionId: null });
    await launchCardSession(7, request, 5);
    expect(client.startSession).toHaveBeenCalledWith(7, null, ['--model', 'opus'], 3, true);
  });

  it('shows the stages the board reports while the launch runs', async () => {
    const start = heldStart();
    let reported: LaunchStage[] = ['telegram'];
    client.getLaunchStages.mockImplementation(() => Promise.resolve({ stages: reported }));
    const running = launchCardSession(7, request, 5);
    expect(cardLaunchOf(7)).toEqual({ kind: 'running', stages: [] });
    await vi.waitFor(() => {
      expect(cardLaunchOf(7)).toEqual({ kind: 'running', stages: ['telegram'] });
    });
    reported = ['telegram', 'bot-father'];
    await vi.waitFor(() => {
      expect(cardLaunchOf(7)).toEqual({ kind: 'running', stages: ['telegram', 'bot-father'] });
    });
    start.finish('tabline-7');
    await running;
    expect(cardLaunchOf(7)).toBeNull();
  });

  it('never steps back to fewer stages once the board reports more', async () => {
    const start = heldStart();
    client.getLaunchStages
      .mockResolvedValueOnce({ stages: ['telegram', 'claude'] })
      .mockResolvedValue({ stages: [] });
    const running = launchCardSession(7, request, 5);
    await vi.waitFor(() => {
      expect(client.getLaunchStages.mock.calls.length).toBeGreaterThan(2);
    });
    expect(cardLaunchOf(7)).toEqual({ kind: 'running', stages: ['telegram', 'claude'] });
    start.finish('tabline-7');
    await running;
  });

  it('starts one launch for a card however often it is asked while one runs', async () => {
    const start = heldStart();
    const first = launchCardSession(7, request, 5);
    const second = launchCardSession(7, request, 5);
    retryCardLaunch(7);
    expect(client.startSession).toHaveBeenCalledOnce();
    start.finish('tabline-7');
    await Promise.all([first, second]);
  });

  it('remembers the launched terminal for the card and tells who listens', async () => {
    const launched: [number, string][] = [];
    const stop = listenToCardLaunched((cardId, target) => launched.push([cardId, target]));
    client.startSession.mockResolvedValue({ target: 'tabline-7', sessionId: null });
    await launchCardSession(7, request, 5);
    stop();
    expect(pendingLaunchOf(7)).toBe('tabline-7');
    expect(launched).toEqual([[7, 'tabline-7']]);
  });

  it('keeps a failed launch with its reason and the stages reached, then retries it', async () => {
    const start = heldStart();
    client.getLaunchStages.mockResolvedValue({ stages: ['telegram', 'claude'] });
    const running = launchCardSession(7, request, 5);
    await vi.waitFor(() => {
      expect(cardLaunchOf(7)).toEqual({ kind: 'running', stages: ['telegram', 'claude'] });
    });
    start.fail(new Error('tmux is not installed'));
    await running;
    expect(cardLaunchOf(7)).toEqual({
      kind: 'failed',
      stages: ['telegram', 'claude'],
      error: 'tmux is not installed',
    });
    client.startSession.mockResolvedValue({ target: 'tabline-7', sessionId: null });
    retryCardLaunch(7);
    expect(cardLaunchOf(7)).toEqual({ kind: 'running', stages: [] });
    await vi.waitFor(() => {
      expect(cardLaunchOf(7)).toBeNull();
    });
    expect(client.startSession).toHaveBeenLastCalledWith(7, null, ['--model', 'opus'], 3, true);
  });

  it('takes the stages a failed launch reached from the board answer, not from the last poll', async () => {
    const start = heldStart();
    const running = launchCardSession(7, request, 60_000);
    start.fail(
      Object.assign(new Error('Claude Code exited'), {
        payload: {
          error: 'Claude Code exited',
          stages: ['telegram', 'bot-chat', 'claude', 'bogus'],
        },
      }),
    );
    await running;
    expect(cardLaunchOf(7)).toEqual({
      kind: 'failed',
      stages: ['telegram', 'bot-chat', 'claude'],
      error: 'Claude Code exited',
    });
  });

  it('forgets a failed launch when dismissed, so the card offers Start again', async () => {
    const start = heldStart();
    const running = launchCardSession(7, request, 60_000);
    start.fail(new Error('tmux is gone'));
    await running;
    dismissCardLaunch(7);
    expect(cardLaunchOf(7)).toBeNull();
    retryCardLaunch(7);
    expect(cardLaunchOf(7)).toBeNull();
  });

  it('tells subscribers each time the launch changes', async () => {
    const changes = vi.fn();
    const stop = subscribeToCardLaunches(changes);
    client.startSession.mockResolvedValue({ target: 'tabline-7', sessionId: null });
    await launchCardSession(7, request, 5);
    stop();
    expect(changes).toHaveBeenCalledTimes(2);
  });
});

describe('stageRowsOf', () => {
  it('shows the card being made, Claude Code still to come, until the board reports a stage', () => {
    expect(stageRowsOf({ kind: 'running', stages: [] })).toEqual([
      { stage: 'card', state: 'current' },
      { stage: 'claude', state: 'waiting' },
    ]);
  });

  it('marks the stages passed, the current one, and Claude Code still to come', () => {
    expect(stageRowsOf({ kind: 'running', stages: ['telegram', 'bot-father'] })).toEqual([
      { stage: 'card', state: 'done' },
      { stage: 'telegram', state: 'done' },
      { stage: 'bot-father', state: 'current' },
      { stage: 'claude', state: 'waiting' },
    ]);
  });

  it('marks the stage a launch failed at', () => {
    expect(
      stageRowsOf({ kind: 'failed', stages: ['telegram', 'claude'], error: 'tmux is gone' }),
    ).toEqual([
      { stage: 'card', state: 'done' },
      { stage: 'telegram', state: 'done' },
      { stage: 'claude', state: 'failed' },
    ]);
  });

  it('marks Claude Code failed when a launch fails before the board reports a stage', () => {
    expect(stageRowsOf({ kind: 'failed', stages: [], error: 'Card #7 is gone' })).toEqual([
      { stage: 'card', state: 'done' },
      { stage: 'claude', state: 'failed' },
    ]);
  });
});
