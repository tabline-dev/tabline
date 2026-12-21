import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { onTestFinished } from 'vitest';
import { openDatabase } from '../src/database.ts';

export function tempDatabasePath(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-core-')));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return join(root, 'nested', 'tracker.db');
}

export function openClosingDatabase(path: string): DatabaseSync {
  const db = openDatabase(path);
  onTestFinished(() => {
    if (db.isOpen) db.close();
  });
  return db;
}

export function tempDatabase(): DatabaseSync {
  return openClosingDatabase(tempDatabasePath());
}
