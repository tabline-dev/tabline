import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { integer } from './columns.ts';

const migrations: readonly string[] = [
  `
  CREATE TABLE account (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    trial_used INTEGER NOT NULL DEFAULT 0 CHECK (trial_used IN (0, 1)),
    pro_until INTEGER
  );

  CREATE TABLE sign_in_code (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used_at INTEGER,
    ip TEXT NOT NULL
  );
  CREATE INDEX sign_in_code_by_email ON sign_in_code (email, created_at);
  CREATE INDEX sign_in_code_by_ip ON sign_in_code (ip, created_at);

  CREATE TABLE device_session (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES account (id),
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    revoked_at INTEGER
  );
  CREATE INDEX device_session_by_account ON device_session (account_id);

  CREATE TABLE pro_extension (
    payment_id TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES account (id),
    months INTEGER NOT NULL CHECK (months > 0),
    applied_at INTEGER NOT NULL
  );
  CREATE INDEX pro_extension_by_account ON pro_extension (account_id);
  `,
  `
  CREATE TABLE failed_verification (
    id INTEGER PRIMARY KEY,
    ip TEXT NOT NULL,
    failed_at INTEGER NOT NULL
  );
  CREATE INDEX failed_verification_by_ip ON failed_verification (ip, failed_at);

  CREATE TABLE trial_key (
    key TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES account (id),
    used_at INTEGER NOT NULL
  );
  `,
  `
  CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES account (id),
    plan_id TEXT NOT NULL,
    months INTEGER NOT NULL CHECK (months > 0),
    amount TEXT NOT NULL,
    payment_id TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'succeeded', 'canceled', 'refunded')),
    confirmation_url TEXT,
    created_at INTEGER NOT NULL,
    paid_at INTEGER,
    pro_from INTEGER,
    pro_to INTEGER,
    refunded_kopecks INTEGER NOT NULL DEFAULT 0,
    receipt_uuid TEXT,
    receipt_url TEXT,
    receipt_state TEXT NOT NULL DEFAULT 'none'
      CHECK (receipt_state IN (
        'none', 'pending', 'issued', 'cancel_pending', 'canceled', 'skipped', 'failed',
        'cancel_failed', 'unknown'
      )),
    receipt_kopecks INTEGER,
    receipt_attempts INTEGER NOT NULL DEFAULT 0,
    receipt_next_try_at INTEGER,
    receipt_since INTEGER,
    receipt_warned INTEGER NOT NULL DEFAULT 0,
    receipt_error TEXT
  );
  CREATE INDEX orders_by_account ON orders (account_id, created_at);
  CREATE INDEX orders_by_status ON orders (status, created_at);
  CREATE INDEX orders_by_receipt ON orders (receipt_state, receipt_next_try_at);

  CREATE TABLE refund (
    refund_id TEXT PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders (id),
    kopecks INTEGER NOT NULL,
    shortened_days INTEGER NOT NULL,
    applied_at INTEGER NOT NULL
  );

  CREATE TABLE npd_auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    inn TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    device_id TEXT NOT NULL,
    enabled_at INTEGER NOT NULL
  );

  CREATE TABLE reminder_sent (
    account_id INTEGER NOT NULL REFERENCES account (id),
    kind TEXT NOT NULL CHECK (kind IN ('ends_soon', 'ended')),
    pro_until INTEGER NOT NULL,
    sent_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, kind, pro_until)
  );
  `,
  `
  ALTER TABLE sign_in_code ADD COLUMN wide_ip TEXT NOT NULL DEFAULT '';
  CREATE INDEX sign_in_code_by_wide_ip ON sign_in_code (wide_ip, created_at);
  CREATE INDEX sign_in_code_by_time ON sign_in_code (created_at);
  ALTER TABLE failed_verification ADD COLUMN wide_ip TEXT NOT NULL DEFAULT '';
  CREATE INDEX failed_verification_by_wide_ip ON failed_verification (wide_ip, failed_at);
  `,
  `
  CREATE TABLE owner_alert_sent (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    sent_at INTEGER NOT NULL
  );
  `,
  `
  CREATE TABLE waitlist (
    email TEXT NOT NULL,
    plan TEXT NOT NULL CHECK (plan IN ('pro', 'team')),
    source TEXT NOT NULL CHECK (source IN ('board', 'site')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (email, plan)
  );
  CREATE INDEX waitlist_by_time ON waitlist (created_at);

  CREATE TABLE waitlist_request (
    id INTEGER PRIMARY KEY,
    ip TEXT NOT NULL,
    wide_ip TEXT NOT NULL,
    requested_at INTEGER NOT NULL
  );
  CREATE INDEX waitlist_request_by_ip ON waitlist_request (ip, requested_at);
  CREATE INDEX waitlist_request_by_wide_ip ON waitlist_request (wide_ip, requested_at);
  CREATE INDEX waitlist_request_by_time ON waitlist_request (requested_at);
  `,
  `
  ALTER TABLE waitlist ADD COLUMN consented_at INTEGER;
  ALTER TABLE waitlist ADD COLUMN consent_text TEXT;
  `,
];

export class CloudDatabaseNewer extends Error {
  constructor(path: string) {
    super(`${path} was written by a newer Tabline cloud; update this one`);
    this.name = new.target.name;
  }
}

export function cloudDatabasePath(stateDir: string): string {
  return join(stateDir, 'cloud.db');
}

export function openCloudDatabase(stateDir: string): DatabaseSync {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  chmodSync(stateDir, 0o700);
  const path = cloudDatabasePath(stateDir);
  closeSync(openSync(path, 'a', 0o600));
  makePrivate(path);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db, path);
    for (const companion of [`${path}-wal`, `${path}-shm`]) makePrivate(companion);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

function makePrivate(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
}

function migrate(db: DatabaseSync, path: string): void {
  const current = userVersion(db);
  if (current > migrations.length) throw new CloudDatabaseNewer(path);
  for (const [index, migration] of migrations.entries()) {
    if (index < current) continue;
    inTransaction(db, () => {
      db.exec(migration);
      db.exec(`PRAGMA user_version = ${String(index + 1)}`);
    });
  }
}

function userVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get();
  if (row === undefined) return 0;
  return integer(row, 'user_version');
}

function isInTransaction(db: DatabaseSync): boolean {
  return db.isTransaction;
}

export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  if (isInTransaction(db)) return work();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (isInTransaction(db)) db.exec('ROLLBACK');
    throw error;
  }
}
