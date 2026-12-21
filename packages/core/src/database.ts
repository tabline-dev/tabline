import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DatabaseNewerThanThisTabline } from './errors.ts';
import { migrate, schemaVersion, userVersion } from './migrations.ts';
import { adoptStepsWithoutList } from './plan-list-repair.ts';

export function schemaIsNewer(db: DatabaseSync): boolean {
  return userVersion(db) > schemaVersion;
}

export function ensureSchemaNotNewer(db: DatabaseSync): void {
  if (schemaIsNewer(db)) throw new DatabaseNewerThanThisTabline();
}

export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    ensureSchemaNotNewer(db);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db);
    adoptStepsWithoutList(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
