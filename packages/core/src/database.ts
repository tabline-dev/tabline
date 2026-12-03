import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DatabaseNewerThanThisTrk } from './errors.ts';
import { migrate, schemaVersion, userVersion } from './migrations.ts';

export function ensureSchemaNotNewer(db: DatabaseSync): void {
  if (userVersion(db) > schemaVersion) throw new DatabaseNewerThanThisTrk();
}

export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    ensureSchemaNotNewer(db);
    db.exec('PRAGMA busy_timeout = 2000');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
