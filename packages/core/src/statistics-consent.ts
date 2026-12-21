import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { inTransaction } from './transaction.ts';

const consentKey = 'statistics_consent';
const installIdKey = 'statistics_install_id';

function readSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key);
  return row === undefined ? null : column.text(row, 'value');
}

function writeSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function statisticsConsent(db: DatabaseSync): boolean | null {
  const stored = readSetting(db, consentKey);
  return stored === null ? null : stored === '1';
}

export function statisticsInstallId(db: DatabaseSync): string | null {
  return readSetting(db, installIdKey);
}

export function setStatisticsConsent(db: DatabaseSync, allowed: boolean): void {
  inTransaction(db, () => {
    writeSetting(db, consentKey, allowed ? '1' : '0');
    if (!allowed) db.prepare('DELETE FROM setting WHERE key = ?').run(installIdKey);
    else if (statisticsInstallId(db) === null) writeSetting(db, installIdKey, randomUUID());
  });
}
