import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/database.ts';
import { schemaVersion, userVersion } from '../src/migrations.ts';
import { inTransaction } from '../src/transaction.ts';
import { tempDatabase, tempDatabasePath } from './temp-database.ts';

function projectCount(db: DatabaseSync): unknown {
  return db.prepare('SELECT count(*) AS n FROM project').get()?.['n'];
}

describe('openDatabase', () => {
  it('creates missing directories and applies every migration', () => {
    const db = tempDatabase();
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row['name']);
    expect(tables).toEqual(['card', 'note', 'plan_item', 'project', 'session']);
    expect(userVersion(db)).toBe(schemaVersion);
  });

  it('keeps the database in WAL mode so several processes can write', () => {
    expect(tempDatabase().prepare('PRAGMA journal_mode').get()?.['journal_mode']).toBe('wal');
  });

  it('opens an already migrated database without failing', () => {
    const path = tempDatabasePath();
    openDatabase(path).close();
    expect(userVersion(openDatabase(path))).toBe(schemaVersion);
  });
});

describe('inTransaction', () => {
  it('rolls back every write when the work throws', () => {
    const db = tempDatabase();
    expect(() =>
      inTransaction(db, () => {
        db.exec("INSERT INTO project (path, name) VALUES ('/a', 'a')");
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(projectCount(db)).toBe(0);
  });

  it('joins an outer transaction instead of nesting', () => {
    const db = tempDatabase();
    inTransaction(db, () => {
      inTransaction(db, () => {
        db.exec("INSERT INTO project (path, name) VALUES ('/a', 'a')");
      });
    });
    expect(projectCount(db)).toBe(1);
  });
});
