import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/database.ts';

export function tempDatabasePath(): string {
  return join(mkdtempSync(join(tmpdir(), 'trk-core-')), 'nested', 'tracker.db');
}

export function tempDatabase(): DatabaseSync {
  return openDatabase(tempDatabasePath());
}
