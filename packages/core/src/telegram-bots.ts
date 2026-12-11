import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import {
  sessionStates,
  type TelegramBot,
  type TelegramBotChoice,
  type TelegramBotHolder,
  type TelegramSessionBot,
} from './types.ts';

export const telegramBotReservationMinutes = 30;
export const telegramBotReleaseRestSeconds = 30;

const timeAgoSql = (amount: number, unit: string) =>
  `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${String(amount)} ${unit}')`;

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
    reservedFor: column.nullableText(row, 'reserved_for'),
    reservedAt: column.nullableText(row, 'reserved_at'),
    createdAt: column.text(row, 'created_at'),
    releasedAt: column.nullableText(row, 'released_at'),
  };
}

export function telegramBotWithId(db: DatabaseSync, telegramBotId: string): TelegramBot | null {
  const row = db.prepare('SELECT * FROM telegram_bot WHERE telegram_bot_id = ?').get(telegramBotId);
  return row === undefined ? null : toTelegramBot(row);
}

export function telegramBotWithUsername(db: DatabaseSync, username: string): TelegramBot | null {
  const row = db.prepare('SELECT * FROM telegram_bot WHERE username = ?').get(username);
  return row === undefined ? null : toTelegramBot(row);
}

export function recordTelegramBotName(db: DatabaseSync, botId: number, name: string): void {
  db.prepare('UPDATE telegram_bot SET name = ? WHERE id = ?').run(name, botId);
}

const reservedNowSql = `telegram_bot.reserved_for IS NOT NULL
  AND telegram_bot.reserved_at > ${timeAgoSql(telegramBotReservationMinutes, 'minutes')}`;

export function isTelegramBotReserved(db: DatabaseSync, botId: number): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM telegram_bot WHERE id = ? AND session_id IS NULL AND ${reservedNowSql}`,
      )
      .get(botId) !== undefined
  );
}

export function addTelegramBot(db: DatabaseSync, created: CreatedTelegramBot): TelegramBot {
  db.prepare('INSERT INTO telegram_bot (telegram_bot_id, username, token) VALUES (?, ?, ?)').run(
    created.telegramBotId,
    created.username,
    created.token,
  );
  const stored = telegramBotWithId(db, created.telegramBotId);
  if (stored === null) throw new Error(`Bot ${created.telegramBotId} was not stored`);
  return stored;
}

export function listTelegramBots(db: DatabaseSync): TelegramBot[] {
  return db.prepare('SELECT * FROM telegram_bot ORDER BY id').all().map(toTelegramBot);
}

export function freeTelegramBots(db: DatabaseSync): TelegramBot[] {
  return db
    .prepare(
      `SELECT * FROM telegram_bot
       WHERE session_id IS NULL
         AND (reserved_at IS NULL OR reserved_at <= ${timeAgoSql(telegramBotReservationMinutes, 'minutes')})
         AND (released_at IS NULL OR released_at <= ${timeAgoSql(telegramBotReleaseRestSeconds, 'seconds')})
       ORDER BY released_at IS NULL, released_at, created_at, id`,
    )
    .all()
    .map(toTelegramBot);
}

function botWithId(db: DatabaseSync, botId: number): TelegramBot {
  const row = db.prepare('SELECT * FROM telegram_bot WHERE id = ?').get(botId);
  if (row === undefined) throw new Error(`Bot ${String(botId)} is not stored`);
  return toTelegramBot(row);
}

export function reserveTelegramBot(
  db: DatabaseSync,
  botId: number,
  launchName: string,
): TelegramBot {
  db.prepare(
    `UPDATE telegram_bot SET reserved_for = ?, reserved_at = ${nowSql}, greeted_at = NULL WHERE id = ?`,
  ).run(launchName, botId);
  return botWithId(db, botId);
}

export function cancelTelegramBotReservation(db: DatabaseSync, botId: number): void {
  db.prepare(
    `UPDATE telegram_bot SET reserved_for = NULL, reserved_at = NULL, greeted_at = NULL
     WHERE id = ? AND session_id IS NULL`,
  ).run(botId);
}

export function telegramBotOfSession(db: DatabaseSync, sessionId: string): TelegramBot | null {
  const row = db.prepare('SELECT * FROM telegram_bot WHERE session_id = ?').get(sessionId);
  return row === undefined ? null : toTelegramBot(row);
}

export interface TelegramBotClaim {
  readonly predecessorId?: string | null;
  readonly launchName?: string | null;
}

function reservedForAnotherLaunch(
  db: DatabaseSync,
  botId: number,
  launchName: string | null,
): boolean {
  const row = db
    .prepare(
      `SELECT reserved_for FROM telegram_bot
       WHERE id = ? AND reserved_for IS NOT NULL
         AND reserved_at > ${timeAgoSql(telegramBotReservationMinutes, 'minutes')}`,
    )
    .get(botId);
  return row !== undefined && column.text(row, 'reserved_for') !== launchName;
}

export function bindTelegramBot(
  db: DatabaseSync,
  telegramBotId: string,
  sessionId: string,
  claim: TelegramBotClaim = {},
): TelegramBot | null {
  return inTransaction(db, () => {
    const bot = telegramBotWithId(db, telegramBotId);
    if (bot === null) return null;
    if (bot.sessionId === sessionId) return bot;
    if (bot.sessionId !== null && bot.sessionId !== (claim.predecessorId ?? null)) return null;
    if (
      bot.sessionId === null &&
      claim.launchName !== undefined &&
      reservedForAnotherLaunch(db, bot.id, claim.launchName)
    ) {
      return null;
    }
    const keepsGreeting =
      bot.sessionId !== null || (bot.reservedFor !== null && bot.reservedFor === claim.launchName);
    releaseTelegramBotOfSession(db, sessionId);
    db.prepare(
      `UPDATE telegram_bot
       SET session_id = ?, released_at = NULL, reserved_for = NULL, reserved_at = NULL,
           greeted_at = CASE WHEN ? THEN greeted_at END
       WHERE id = ?`,
    ).run(sessionId, Number(keepsGreeting), bot.id);
    return telegramBotWithId(db, telegramBotId);
  });
}

export function releaseTelegramBotOfSession(
  db: DatabaseSync,
  sessionId: string,
): TelegramBot | null {
  const bot = telegramBotOfSession(db, sessionId);
  if (bot === null) return null;
  db.prepare(
    `UPDATE telegram_bot SET session_id = NULL, released_at = ${nowSql}, greeted_at = NULL WHERE id = ?`,
  ).run(bot.id);
  return telegramBotWithId(db, bot.telegramBotId);
}

export function telegramBotsOfDoneCards(
  db: DatabaseSync,
  exceptSessionId: string | null,
): TelegramBot[] {
  return db
    .prepare(
      `SELECT telegram_bot.*
       FROM telegram_bot
       JOIN session ON session.id = telegram_bot.session_id
       JOIN card ON card.id = session.card_id
       WHERE card.status = 'done' AND session.id IS NOT ?
       ORDER BY session.last_activity_at, telegram_bot.id`,
    )
    .all(exceptSessionId)
    .map(toTelegramBot);
}

export function telegramBotGreeted(db: DatabaseSync, botId: number): boolean {
  const row = db.prepare('SELECT greeted_at FROM telegram_bot WHERE id = ?').get(botId);
  return row !== undefined && column.nullableText(row, 'greeted_at') !== null;
}

export function markTelegramBotGreeted(db: DatabaseSync, botId: number): void {
  db.prepare(`UPDATE telegram_bot SET greeted_at = ${nowSql} WHERE id = ?`).run(botId);
}

export function telegramBotChatOpened(db: DatabaseSync, botId: number): boolean {
  const row = db.prepare('SELECT chat_opened_at FROM telegram_bot WHERE id = ?').get(botId);
  return row !== undefined && column.nullableText(row, 'chat_opened_at') !== null;
}

export function markTelegramBotChatOpened(db: DatabaseSync, botId: number): void {
  db.prepare(`UPDATE telegram_bot SET chat_opened_at = ${nowSql} WHERE id = ?`).run(botId);
}

export function countTelegramBots(db: DatabaseSync): number {
  const row = db.prepare('SELECT count(*) AS count FROM telegram_bot').get();
  return row === undefined ? 0 : column.integer(row, 'count');
}

export function listSessionTelegramBots(db: DatabaseSync): TelegramSessionBot[] {
  return db
    .prepare(
      `SELECT telegram_bot.username, telegram_bot.session_id,
              COALESCE(NULLIF(trim(session.title), ''), card.title) AS session_title,
              session.state
       FROM telegram_bot
       JOIN session ON session.id = telegram_bot.session_id
       LEFT JOIN card ON card.id = session.card_id
       ORDER BY telegram_bot.id`,
    )
    .all()
    .map((row) => ({
      sessionId: column.text(row, 'session_id'),
      sessionTitle: column.nullableText(row, 'session_title'),
      username: column.text(row, 'username'),
      sessionState: column.oneOf(row, 'state', sessionStates),
    }));
}

function holderOf(row: column.Row, sessionId: string): TelegramBotHolder {
  const holderId = column.nullableText(row, 'session_id');
  if (holderId === sessionId) return { kind: 'this-session' };
  if (holderId !== null) {
    return {
      kind: 'other-session',
      sessionId: holderId,
      sessionTitle: column.nullableText(row, 'session_title'),
      cardId: column.nullableInteger(row, 'card_id'),
    };
  }
  return column.integer(row, 'reserved') === 1 ? { kind: 'reserved' } : { kind: 'free' };
}

export function listTelegramBotChoices(db: DatabaseSync, sessionId: string): TelegramBotChoice[] {
  return db
    .prepare(
      `SELECT telegram_bot.username, telegram_bot.name, telegram_bot.session_id,
              COALESCE(card.title, NULLIF(trim(session.title), '')) AS session_title,
              session.card_id,
              CASE WHEN ${reservedNowSql} THEN 1 ELSE 0 END AS reserved
       FROM telegram_bot
       LEFT JOIN session ON session.id = telegram_bot.session_id
       LEFT JOIN card ON card.id = session.card_id
       ORDER BY telegram_bot.id`,
    )
    .all()
    .map((row) => ({
      username: column.text(row, 'username'),
      name: column.nullableText(row, 'name'),
      holder: holderOf(row, sessionId),
    }));
}

export type TelegramBotMove =
  | { readonly kind: 'moved'; readonly bot: TelegramBot }
  | { readonly kind: 'taken'; readonly holderId: string | null }
  | { readonly kind: 'missing' };

export function moveTelegramBotToSession(
  db: DatabaseSync,
  telegramBotId: string,
  sessionId: string,
  expectedHolderId: string | null,
): TelegramBotMove {
  return inTransaction(db, (): TelegramBotMove => {
    const bot = telegramBotWithId(db, telegramBotId);
    if (bot === null) return { kind: 'missing' };
    if (bot.sessionId === sessionId) return { kind: 'moved', bot };
    if (bot.sessionId !== expectedHolderId) return { kind: 'taken', holderId: bot.sessionId };
    if (bot.sessionId === null && isTelegramBotReserved(db, bot.id)) {
      return { kind: 'taken', holderId: null };
    }
    if (bot.sessionId !== null) releaseTelegramBotOfSession(db, bot.sessionId);
    const bound = bindTelegramBot(db, telegramBotId, sessionId);
    return bound === null ? { kind: 'missing' } : { kind: 'moved', bot: bound };
  });
}
