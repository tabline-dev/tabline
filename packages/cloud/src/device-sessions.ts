import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { integer, type Row, text } from './columns.ts';

export interface DeviceSession {
  readonly id: number;
  readonly name: string;
  readonly createdAt: number;
  readonly lastSeenAt: number;
}

export interface CallingSession {
  readonly id: number;
  readonly accountId: number;
}

const lastSeenPrecisionMs = 60 * 1000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

function hashOfToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createDeviceSession(
  db: DatabaseSync,
  accountId: number,
  name: string,
  now: Date,
): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare(
    `INSERT INTO device_session (account_id, token_hash, name, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(accountId, hashOfToken(token), name, now.getTime(), now.getTime());
  return token;
}

export function sessionOfToken(db: DatabaseSync, token: string, now: Date): CallingSession | null {
  if (!tokenPattern.test(token)) return null;
  const row = db
    .prepare(
      `SELECT id, account_id, last_seen_at FROM device_session
       WHERE token_hash = ? AND revoked_at IS NULL`,
    )
    .get(hashOfToken(token));
  if (row === undefined) return null;
  const id = integer(row, 'id');
  if (now.getTime() - integer(row, 'last_seen_at') >= lastSeenPrecisionMs) {
    db.prepare('UPDATE device_session SET last_seen_at = ? WHERE id = ?').run(now.getTime(), id);
  }
  return { id, accountId: integer(row, 'account_id') };
}

export function sessionsOfAccount(db: DatabaseSync, accountId: number): DeviceSession[] {
  return db
    .prepare(
      `SELECT id, name, created_at, last_seen_at FROM device_session
       WHERE account_id = ? AND revoked_at IS NULL ORDER BY id`,
    )
    .all(accountId)
    .map(deviceSessionOf);
}

function deviceSessionOf(row: Row): DeviceSession {
  return {
    id: integer(row, 'id'),
    name: text(row, 'name'),
    createdAt: integer(row, 'created_at'),
    lastSeenAt: integer(row, 'last_seen_at'),
  };
}

export function revokeDeviceSession(
  db: DatabaseSync,
  accountId: number,
  sessionId: number,
  now: Date,
): boolean {
  const { changes } = db
    .prepare(
      `UPDATE device_session SET revoked_at = ?
       WHERE id = ? AND account_id = ? AND revoked_at IS NULL`,
    )
    .run(now.getTime(), sessionId, accountId);
  return changes > 0;
}
