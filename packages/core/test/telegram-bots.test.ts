import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ensureProject } from '../src/projects.ts';
import { recordSession, setSessionState } from '../src/sessions.ts';
import {
  addTelegramBot,
  bindTelegramBot,
  cancelTelegramBotReservation,
  countTelegramBots,
  freeTelegramBots,
  listSessionTelegramBots,
  markTelegramBotChatOpened,
  markTelegramBotGreeted,
  releaseTelegramBotOfSession,
  reserveTelegramBot,
  telegramBotChatOpened,
  telegramBotGreeted,
  telegramBotOfSession,
} from '../src/telegram-bots.ts';
import { tempDatabase } from './temp-database.ts';

const firstSession = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const secondSession = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function withSessions(): DatabaseSync {
  const db = tempDatabase();
  const projectId = ensureProject(db, '/work/app').id;
  for (const id of [firstSession, secondSession]) {
    recordSession(db, {
      id,
      projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
  }
  return db;
}

function addBot(db: DatabaseSync, number: number) {
  return addTelegramBot(db, {
    telegramBotId: String(7_000_000_000 + number),
    username: `tabline_0000000${String(number)}_bot`,
    token: `${String(7_000_000_000 + number)}:${'A'.repeat(35)}`,
  });
}

function releasedAt(db: DatabaseSync, botId: number, when: string): void {
  db.prepare('UPDATE telegram_bot SET released_at = ? WHERE id = ?').run(when, botId);
}

function ageRelease(db: DatabaseSync, botId: number, seconds: number): void {
  db.prepare(
    `UPDATE telegram_bot SET released_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' seconds') WHERE id = ?`,
  ).run(seconds, botId);
}

function ageReservation(db: DatabaseSync, botId: number, minutes: number): void {
  db.prepare(
    `UPDATE telegram_bot SET reserved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' minutes') WHERE id = ?`,
  ).run(minutes, botId);
}

const freeIds = (db: DatabaseSync) => freeTelegramBots(db).map((bot) => bot.id);

describe('telegram bot pool', () => {
  it('stores a created bot as free and never used', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    expect(bot).toMatchObject({
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: `7000000001:${'A'.repeat(35)}`,
      sessionId: null,
      reservedFor: null,
      reservedAt: null,
      releasedAt: null,
    });
    expect(freeTelegramBots(db)).toEqual([bot]);
    expect(countTelegramBots(db)).toBe(1);
  });

  it('binds a bot to a session and no longer counts it as free', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    expect(telegramBotOfSession(db, firstSession)).toMatchObject({
      id: bot.id,
      sessionId: firstSession,
    });
    expect(freeTelegramBots(db)).toEqual([]);
  });

  it('never moves a bot bound to another session', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    expect(bindTelegramBot(db, bot.telegramBotId, secondSession)).toBeNull();
    expect(telegramBotOfSession(db, firstSession)?.id).toBe(bot.id);
    expect(telegramBotOfSession(db, secondSession)).toBeNull();
  });

  it('moves a bot to the session that succeeds its session in the same process', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    bindTelegramBot(db, bot.telegramBotId, secondSession, { predecessorId: firstSession });
    expect(telegramBotOfSession(db, firstSession)).toBeNull();
    expect(telegramBotOfSession(db, secondSession)?.id).toBe(bot.id);
  });

  it('keeps one bot per session, freeing the one the session had before', () => {
    const db = withSessions();
    const first = addBot(db, 1);
    const second = addBot(db, 2);
    bindTelegramBot(db, first.telegramBotId, firstSession);
    bindTelegramBot(db, second.telegramBotId, firstSession);
    expect(telegramBotOfSession(db, firstSession)?.id).toBe(second.id);
    ageRelease(db, first.id, 31);
    expect(freeIds(db)).toEqual([first.id]);
  });

  it('ignores binding a bot it does not know', () => {
    const db = withSessions();
    expect(bindTelegramBot(db, '123', firstSession)).toBeNull();
    expect(telegramBotOfSession(db, firstSession)).toBeNull();
  });

  it('releases the bot of a session and records when', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    const released = releaseTelegramBotOfSession(db, firstSession);
    expect(released).toMatchObject({ id: bot.id, sessionId: null });
    expect(released?.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(telegramBotOfSession(db, firstSession)).toBeNull();
  });

  it('does not offer a bot released less than 30 seconds ago', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    releaseTelegramBotOfSession(db, firstSession);
    expect(freeIds(db)).toEqual([]);
    ageRelease(db, bot.id, 29);
    expect(freeIds(db)).toEqual([]);
    ageRelease(db, bot.id, 31);
    expect(freeIds(db)).toEqual([bot.id]);
  });

  it('releases nothing for a session without a bot', () => {
    const db = withSessions();
    addBot(db, 1);
    expect(releaseTelegramBotOfSession(db, firstSession)).toBeNull();
  });

  it('offers released bots oldest first, before bots never used', () => {
    const db = withSessions();
    const neverUsed = addBot(db, 1);
    const releasedLater = addBot(db, 2);
    const releasedEarlier = addBot(db, 3);
    releasedAt(db, releasedLater.id, '2026-12-02T10:00:00.000Z');
    releasedAt(db, releasedEarlier.id, '2026-12-01T10:00:00.000Z');
    expect(freeIds(db)).toEqual([releasedEarlier.id, releasedLater.id, neverUsed.id]);
  });

  it('frees the bot of a session that is deleted', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    db.prepare('DELETE FROM session WHERE id = ?').run(firstSession);
    expect(freeIds(db)).toEqual([bot.id]);
  });

  it('holds a reserved bot for its launch for 30 minutes', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    expect(reserveTelegramBot(db, bot.id, 'tabline-0a1b2c3d')).toMatchObject({
      reservedFor: 'tabline-0a1b2c3d',
    });
    expect(freeIds(db)).toEqual([]);
    ageReservation(db, bot.id, 29);
    expect(freeIds(db)).toEqual([]);
    ageReservation(db, bot.id, 31);
    expect(freeIds(db)).toEqual([bot.id]);
  });

  it('frees a reservation that is cancelled', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-0a1b2c3d');
    cancelTelegramBotReservation(db, bot.id);
    expect(freeIds(db)).toEqual([bot.id]);
  });

  it('ends the reservation when the bot is bound to its session', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-0a1b2c3d');
    expect(bindTelegramBot(db, bot.telegramBotId, firstSession)).toMatchObject({
      reservedFor: null,
      reservedAt: null,
    });
    releaseTelegramBotOfSession(db, firstSession);
    ageRelease(db, bot.id, 31);
    expect(freeIds(db)).toEqual([bot.id]);
  });

  it('refuses to bind a bot reserved for another launch', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-0000000c');
    expect(
      bindTelegramBot(db, bot.telegramBotId, firstSession, { launchName: 'tabline-0000000a' }),
    ).toBeNull();
    expect(bindTelegramBot(db, bot.telegramBotId, firstSession, { launchName: null })).toBeNull();
    expect(
      bindTelegramBot(db, bot.telegramBotId, secondSession, { launchName: 'tabline-0000000c' }),
    ).toMatchObject({ sessionId: secondSession });
  });

  it('lets a launch bind a bot whose reservation for another launch has expired', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-0000000c');
    ageReservation(db, bot.id, 31);
    expect(
      bindTelegramBot(db, bot.telegramBotId, firstSession, { launchName: 'tabline-0000000a' }),
    ).toMatchObject({ sessionId: firstSession });
  });

  it('lists the bots bound to sessions with the session title and state', () => {
    const db = withSessions();
    const first = addBot(db, 1);
    const second = addBot(db, 2);
    addBot(db, 3);
    bindTelegramBot(db, first.telegramBotId, firstSession);
    bindTelegramBot(db, second.telegramBotId, secondSession);
    db.prepare('UPDATE session SET title = ? WHERE id = ?').run('Fix the login', firstSession);
    setSessionState(db, secondSession, 'ended');
    expect(listSessionTelegramBots(db)).toEqual([
      {
        sessionId: firstSession,
        sessionTitle: 'Fix the login',
        username: first.username,
        sessionState: 'idle',
      },
      {
        sessionId: secondSession,
        sessionTitle: null,
        username: second.username,
        sessionState: 'ended',
      },
    ]);
  });
});

describe('bot greetings', () => {
  it('remembers that a bot greeted its session while the session keeps it', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-launch');
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
    markTelegramBotGreeted(db, bot.id);
    bindTelegramBot(db, bot.telegramBotId, firstSession, { launchName: 'tabline-launch' });
    expect(telegramBotGreeted(db, bot.id)).toBe(true);
  });

  it('greets again once the bot is released and given to another session', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    markTelegramBotGreeted(db, bot.id);
    releaseTelegramBotOfSession(db, firstSession);
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
    bindTelegramBot(db, bot.telegramBotId, secondSession);
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
  });

  it('greets again after a cancelled reservation or a new one', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-first');
    markTelegramBotGreeted(db, bot.id);
    cancelTelegramBotReservation(db, bot.id);
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
    reserveTelegramBot(db, bot.id, 'tabline-second');
    markTelegramBotGreeted(db, bot.id);
    reserveTelegramBot(db, bot.id, 'tabline-third');
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
  });

  it('greets again when a bot reserved for another launch goes to a session', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    reserveTelegramBot(db, bot.id, 'tabline-launch');
    markTelegramBotGreeted(db, bot.id);
    ageReservation(db, bot.id, 31);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
  });

  it('keeps the greeting when a session hands its bot to the session that follows it', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    markTelegramBotGreeted(db, bot.id);
    bindTelegramBot(db, bot.telegramBotId, secondSession, { predecessorId: firstSession });
    expect(telegramBotGreeted(db, bot.id)).toBe(true);
  });
});

describe('bot chats', () => {
  it('treats the chat of a new bot as not opened yet', () => {
    const db = withSessions();
    expect(telegramBotChatOpened(db, addBot(db, 1).id)).toBe(false);
  });

  it('remembers an opened chat across reservations, sessions and releases', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    markTelegramBotChatOpened(db, bot.id);
    reserveTelegramBot(db, bot.id, 'tabline-launch');
    cancelTelegramBotReservation(db, bot.id);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    releaseTelegramBotOfSession(db, firstSession);
    expect(telegramBotChatOpened(db, bot.id)).toBe(true);
  });
});
