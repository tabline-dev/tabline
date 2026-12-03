import { describe, expect, it } from 'vitest';
import { createCard, getCard, updateCard } from '../src/cards.ts';
import { UsageStillAtLimit } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  clearPause,
  getSession,
  pauseSession,
  recordSession,
  recordSessionReadings,
  recordStop,
  setSessionState,
  usagePausesDue,
} from '../src/sessions.ts';
import {
  latestUsage,
  liftPause,
  pauseCheckOf,
  recordUsage,
  usageLimitOf,
  usageLimitReached,
} from '../src/usage.ts';
import { tempDatabase } from './temp-database.ts';

const fiveHourReset = '2026-12-03T15:00:00.000Z';
const sevenDayReset = '2026-12-08T09:00:00.000Z';
const beforeResets = new Date('2026-12-03T12:00:00.000Z');

function setup() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
  recordSession(db, {
    id: 's1',
    projectId: project.id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: card.id,
  });
  return { db, card };
}

describe('the usage snapshot', () => {
  it('is unknown until a status line reports it', () => {
    const { db } = setup();
    expect(latestUsage(db)).toBeNull();
  });

  it('keeps the latest windows with their reset times', () => {
    const { db } = setup();
    recordUsage(db, {
      fiveHour: { usedPercent: 23.5, resetsAt: fiveHourReset },
      sevenDay: { usedPercent: 41, resetsAt: sevenDayReset },
    });
    recordUsage(db, { fiveHour: { usedPercent: 30, resetsAt: fiveHourReset }, sevenDay: null });
    expect(latestUsage(db)).toMatchObject({
      fiveHour: { usedPercent: 30, resetsAt: fiveHourReset },
      sevenDay: { usedPercent: 41, resetsAt: sevenDayReset },
    });
    expect(latestUsage(db)?.observedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('keeps the newer numbers when an idle session reports stale, lower ones', () => {
    const { db } = setup();
    const current = {
      fiveHour: { usedPercent: 82, resetsAt: fiveHourReset },
      sevenDay: { usedPercent: 41, resetsAt: sevenDayReset },
    };
    recordUsage(db, current, new Date('2026-12-03T12:00:00.000Z'));
    const stale = {
      fiveHour: { usedPercent: 30, resetsAt: fiveHourReset },
      sevenDay: { usedPercent: 20, resetsAt: '2026-12-01T09:00:00.000Z' },
    };
    expect(recordUsage(db, stale, new Date('2026-12-03T12:05:00.000Z'))).toBe(false);
    expect(latestUsage(db)).toEqual({ ...current, observedAt: '2026-12-03T12:00:00.000Z' });
  });

  it('takes a window that resets later as the current one, even at a lower percent', () => {
    const { db } = setup();
    recordUsage(db, { fiveHour: { usedPercent: 95, resetsAt: fiveHourReset }, sevenDay: null });
    const nextWindow = { usedPercent: 3, resetsAt: '2026-12-03T20:00:00.000Z' };
    recordUsage(db, { fiveHour: nextWindow, sevenDay: null });
    expect(latestUsage(db)?.fiveHour).toEqual(nextWindow);
  });

  it('writes nothing when the same values arrive again within a minute', () => {
    const { db } = setup();
    const usage = { fiveHour: { usedPercent: 23, resetsAt: fiveHourReset }, sevenDay: null };
    expect(recordUsage(db, usage, new Date('2026-12-03T12:00:00.000Z'))).toBe(true);
    expect(recordUsage(db, usage, new Date('2026-12-03T12:00:30.000Z'))).toBe(false);
    expect(recordUsage(db, usage, new Date('2026-12-03T12:01:30.000Z'))).toBe(true);
    expect(latestUsage(db)?.observedAt).toBe('2026-12-03T12:01:30.000Z');
  });
});

describe('the usage limit of a card', () => {
  const usage = {
    fiveHour: { usedPercent: 82.4, resetsAt: fiveHourReset },
    sevenDay: { usedPercent: 90, resetsAt: sevenDayReset },
    observedAt: '2026-12-03T11:59:00.000Z',
  };

  it('is reached by the highest window at or above the threshold', () => {
    expect(usageLimitReached(usage, 80, beforeResets)).toEqual({
      window: 'seven-day',
      usedPercent: 90,
      resetsAt: sevenDayReset,
      pauseAtPercent: 80,
      pausedUntil: sevenDayReset,
    });
  });

  it('pauses until the latest reset among the windows that reached the threshold', () => {
    const fiveHourHigher = { ...usage, fiveHour: { usedPercent: 95, resetsAt: fiveHourReset } };
    expect(usageLimitReached(fiveHourHigher, 80, beforeResets)).toMatchObject({
      window: 'five-hour',
      usedPercent: 95,
      pausedUntil: sevenDayReset,
    });
    expect(usageLimitReached(fiveHourHigher, 91, beforeResets)?.pausedUntil).toBe(fiveHourReset);
  });

  it('is not reached below the threshold or without one', () => {
    expect(usageLimitReached(usage, 95, beforeResets)).toBeNull();
    expect(usageLimitReached(usage, null, beforeResets)).toBeNull();
    expect(usageLimitReached(null, 80, beforeResets)).toBeNull();
  });

  it('ignores a window whose reset time has passed', () => {
    const afterFiveHourReset = new Date('2026-12-03T15:00:01.000Z');
    expect(usageLimitReached(usage, 85, afterFiveHourReset)?.window).toBe('seven-day');
    expect(usageLimitReached({ ...usage, sevenDay: null }, 80, afterFiveHourReset)).toBeNull();
  });

  it('is stored on the card and can be turned off again', () => {
    const { db, card } = setup();
    expect(getCard(db, card.id).pauseAtPercent).toBeNull();
    expect(updateCard(db, card.id, { pauseAtPercent: 80 }).pauseAtPercent).toBe(80);
    expect(updateCard(db, card.id, { title: 'Renamed' }).pauseAtPercent).toBe(80);
    expect(updateCard(db, card.id, { pauseAtPercent: null }).pauseAtPercent).toBeNull();
  });

  it('is read for a session together with the latest usage in one check', () => {
    const { db, card } = setup();
    updateCard(db, card.id, { pauseAtPercent: 80 });
    recordUsage(db, { fiveHour: usage.fiveHour, sevenDay: null });
    expect(pauseCheckOf(db, 's1')).toMatchObject({
      cardId: card.id,
      pauseAtPercent: 80,
      state: 'idle',
      pausedUntil: null,
      usage: { fiveHour: usage.fiveHour, sevenDay: null },
    });
    expect(pauseCheckOf(db, 'unknown')).toBeNull();
  });
});

describe('a paused session', () => {
  it('records until when and why it is paused', () => {
    const { db } = setup();
    expect(pauseSession(db, 's1', 'usage', fiveHourReset)).toMatchObject({
      state: 'paused',
      pausedUntil: fiveHourReset,
      pauseReason: 'usage',
    });
  });

  it('stays paused when the agent stops or asks for attention', () => {
    const { db } = setup();
    pauseSession(db, 's1', 'usage', fiveHourReset);
    expect(recordStop(db, 's1', 'Waiting for the reset')).toMatchObject({
      state: 'paused',
      lastMessage: 'Waiting for the reset',
    });
    expect(setSessionState(db, 's1', 'waiting_for_you').state).toBe('paused');
  });

  it('ends like any other session', () => {
    const { db } = setup();
    pauseSession(db, 's1', 'manual', null);
    expect(setSessionState(db, 's1', 'ended').state).toBe('ended');
  });

  it('becomes idle and forgets the pause once cleared', () => {
    const { db } = setup();
    pauseSession(db, 's1', 'usage', fiveHourReset);
    expect(clearPause(db, 's1')).toMatchObject({
      state: 'idle',
      pausedUntil: null,
      pauseReason: null,
    });
  });

  it('is due to resume once its usage window has reset, not when paused by hand', () => {
    const { db, card } = setup();
    recordSession(db, {
      id: 's2',
      projectId: card.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    pauseSession(db, 's1', 'usage', fiveHourReset);
    pauseSession(db, 's2', 'manual', null);
    expect(usagePausesDue(db, beforeResets)).toEqual([]);
    expect(usagePausesDue(db, new Date('2026-12-03T15:00:00.000Z')).map((s) => s.id)).toEqual([
      's1',
    ]);
  });
});

describe('the readings a status line reports', () => {
  it('records the context use and cost of a known session', () => {
    const { db } = setup();
    recordSessionReadings(db, 's1', { contextPercent: 37.5, costUsd: 1.25 });
    expect(getSession(db, 's1')).toMatchObject({ contextPercent: 37.5, costUsd: 1.25 });
  });

  it('creates no session it has not seen through the hooks', () => {
    const { db } = setup();
    expect(recordSessionReadings(db, 'unknown', { contextPercent: 1, costUsd: 0 })).toBe(false);
  });
});

describe('lifting a pause by hand', () => {
  function pausedAtUsage() {
    const { db, card } = setup();
    updateCard(db, card.id, { pauseAtPercent: 80 });
    const resetsAt = new Date(Date.now() + 3_600_000).toISOString();
    recordUsage(db, { fiveHour: { usedPercent: 85, resetsAt }, sevenDay: null });
    pauseSession(db, 's1', 'usage', resetsAt);
    return { db, resetsAt };
  }

  it('refuses a usage pause while usage is still at the threshold', () => {
    const { db } = pausedAtUsage();
    expect(() => liftPause(db, 's1', { force: false })).toThrow(UsageStillAtLimit);
    expect(getSession(db, 's1').state).toBe('paused');
  });

  it('lifts a usage pause when forced and ignores that window until it resets', () => {
    const { db } = pausedAtUsage();
    expect(liftPause(db, 's1', { force: true }).state).toBe('idle');
    expect(usageLimitOf(pauseCheckOf(db, 's1'), new Date())).toBeNull();
  });

  it('lifts a manual pause without force', () => {
    const { db } = setup();
    pauseSession(db, 's1', 'manual', null);
    expect(liftPause(db, 's1', { force: false })).toMatchObject({
      state: 'idle',
      pauseReason: null,
    });
  });
});
