import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import type { TelegramBot } from './types.ts';

export interface CreatedTelegramBot {
  readonly telegramBotId: string;
  readonly username: string;
  readonly token: string;
}

function toTelegramBot(row: column.Row): TelegramBot {
  return {
    id: column.integer(row, 'id'),
    telegramBotId: column.text(row, 'telegram_bot_id'),
    username: column.text(row, 'username'),
    token: column.text(row, 'token'),
    sessionId: column.nullableText(row, 'session_id'),
    createdAt: column.text(row, 'created_at'),
    releasedAt: column.nullableText(row, 'released_at'),
  };
}

function botWithTelegramId(db: DatabaseSync, telegramBotId: string): TelegramBot | null {
  const row = db.prepare('SELECT * FROM telegram_bot WHERE telegram_bot_id = ?').get(telegramBotId);
  return row === undefined ? null : toTelegramBot(row);
}

export function addTelegramBot(db: DatabaseSync, created: CreatedTelegramBot): TelegramBot {
  db.prepare('INSERT INTO telegram_bot (telegram_bot_id, username, token) VALUES (?, ?, ?)').run(
    created.telegramBotId,
    created.username,
    created.token,
  );
  const stored = botWithTelegramId(db, created.telegramBotId);
  if (stored === null) throw new Error(`Bot ${created.telegramBotId} was not stored`);
  return stored;
}

export function freeTelegramBots(db: DatabaseSync): TelegramBot[] {
  return db
    .prepare(
      `SELECT * FROM telegram_bot WHERE session_id IS NULL
       ORDER BY released_at IS NULL, released_at, created_at, id`,
    )
    .all()
    .map(toTelegramBot);
}

export function telegramBotOfSession(db: DatabaseSync, sessionId: string): TelegramBot | null {
  const row = db.prepare('SELECT * FROM telegram_bot WHERE session_id = ?').get(sessionId);
  return row === undefined ? null : toTelegramBot(row);
}

export function bindTelegramBot(
  db: DatabaseSync,
  telegramBotId: string,
  sessionId: string,
): TelegramBot | null {
  return inTransaction(db, () => {
    const bot = botWithTelegramId(db, telegramBotId);
    if (bot === null) return null;
    if (bot.sessionId === sessionId) return bot;
    releaseTelegramBotOfSession(db, sessionId);
    db.prepare('UPDATE telegram_bot SET session_id = ?, released_at = NULL WHERE id = ?').run(
      sessionId,
      bot.id,
    );
    return botWithTelegramId(db, telegramBotId);
  });
}

export function releaseTelegramBotOfSession(
  db: DatabaseSync,
  sessionId: string,
): TelegramBot | null {
  const bot = telegramBotOfSession(db, sessionId);
  if (bot === null) return null;
  db.prepare(`UPDATE telegram_bot SET session_id = NULL, released_at = ${nowSql} WHERE id = ?`).run(
    bot.id,
  );
  return botWithTelegramId(db, bot.telegramBotId);
}

export function countTelegramBots(db: DatabaseSync): number {
  const row = db.prepare('SELECT count(*) AS count FROM telegram_bot').get();
  return row === undefined ? 0 : column.integer(row, 'count');
}
