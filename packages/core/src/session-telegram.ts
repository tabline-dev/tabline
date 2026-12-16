import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { SessionNotFound } from './errors.ts';

const defaultInstructionsKey = 'telegram_reply_instructions';
const botsEnabledKey = 'telegram_bots_enabled';
const contextInstructionsLimit = 2000;

function storedSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key);
  return row === undefined ? null : column.text(row, 'value');
}

function storeSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function telegramBotsEnabled(db: DatabaseSync): boolean {
  return storedSetting(db, botsEnabledKey) !== '0';
}

export function setTelegramBotsEnabled(db: DatabaseSync, enabled: boolean): void {
  storeSetting(db, botsEnabledKey, enabled ? '1' : '0');
}

export function defaultTelegramInstructions(db: DatabaseSync): string {
  return storedSetting(db, defaultInstructionsKey) ?? '';
}

export function setDefaultTelegramInstructions(db: DatabaseSync, instructions: string): void {
  storeSetting(db, defaultInstructionsKey, instructions);
}

export function sessionTelegramInstructions(db: DatabaseSync, sessionId: string): string | null {
  const row = db.prepare('SELECT telegram_instructions FROM session WHERE id = ?').get(sessionId);
  if (row === undefined) throw new SessionNotFound(sessionId);
  return column.nullableText(row, 'telegram_instructions');
}

export function setSessionTelegramInstructions(
  db: DatabaseSync,
  sessionId: string,
  instructions: string | null,
): void {
  const result = db
    .prepare('UPDATE session SET telegram_instructions = ? WHERE id = ?')
    .run(instructions, sessionId);
  if (result.changes === 0) throw new SessionNotFound(sessionId);
}

export function effectiveTelegramInstructions(db: DatabaseSync, sessionId: string): string {
  return sessionTelegramInstructions(db, sessionId) ?? defaultTelegramInstructions(db);
}

export function telegramInstructionsForContext(db: DatabaseSync, sessionId: string): string {
  return effectiveTelegramInstructions(db, sessionId).trim().slice(0, contextInstructionsLimit);
}

export function recordTelegramInstructionsAtStart(
  db: DatabaseSync,
  sessionId: string,
  instructions: string | null,
): void {
  const result = db
    .prepare('UPDATE session SET telegram_instructions_at_start = ? WHERE id = ?')
    .run(instructions, sessionId);
  if (result.changes === 0) throw new SessionNotFound(sessionId);
}

export function telegramInstructionsAtStart(db: DatabaseSync, sessionId: string): string | null {
  const row = db
    .prepare('SELECT telegram_instructions_at_start FROM session WHERE id = ?')
    .get(sessionId);
  if (row === undefined) throw new SessionNotFound(sessionId);
  return column.nullableText(row, 'telegram_instructions_at_start');
}

export function telegramInstructionsChangedSinceStart(
  db: DatabaseSync,
  sessionId: string,
): boolean {
  return (
    telegramInstructionsAtStart(db, sessionId) !== telegramInstructionsForContext(db, sessionId)
  );
}

export function telegramDeclined(db: DatabaseSync, sessionId: string): boolean {
  const row = db.prepare('SELECT telegram_declined FROM session WHERE id = ?').get(sessionId);
  if (row === undefined) throw new SessionNotFound(sessionId);
  return column.integer(row, 'telegram_declined') === 1;
}

export function setTelegramDeclined(db: DatabaseSync, sessionId: string, declined: boolean): void {
  const result = db
    .prepare('UPDATE session SET telegram_declined = ? WHERE id = ?')
    .run(declined ? 1 : 0, sessionId);
  if (result.changes === 0) throw new SessionNotFound(sessionId);
}
