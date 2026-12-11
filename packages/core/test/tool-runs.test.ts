import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ensureProject } from '../src/projects.ts';
import { recordSession } from '../src/sessions.ts';
import { recordToolRunStart, takeToolRunStart } from '../src/tool-runs.ts';
import { tempDatabase } from './temp-database.ts';

function databaseWithSession(): DatabaseSync {
  const db = tempDatabase();
  recordSession(db, {
    id: 's1',
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  return db;
}

describe('tool runs', () => {
  it('gives back the start of a tool run once and forgets it', () => {
    const db = databaseWithSession();
    recordToolRunStart(db, 's1', 'toolu_1', 1_700_000_000_123);
    recordToolRunStart(db, 's1', 'toolu_2', 1_700_000_000_456);
    expect(takeToolRunStart(db, 's1', 'toolu_1')).toBe(1_700_000_000_123);
    expect(takeToolRunStart(db, 's1', 'toolu_1')).toBeNull();
    expect(takeToolRunStart(db, 's1', 'toolu_2')).toBe(1_700_000_000_456);
  });

  it('keeps no start for a session it does not know', () => {
    const db = databaseWithSession();
    recordToolRunStart(db, 'unknown', 'toolu_1', 1);
    expect(takeToolRunStart(db, 'unknown', 'toolu_1')).toBeNull();
  });

  it('drops starts older than a day when a new run starts', () => {
    const db = databaseWithSession();
    const now = 1_700_000_000_000;
    recordToolRunStart(db, 's1', 'stale', now - 25 * 60 * 60 * 1000);
    recordToolRunStart(db, 's1', 'fresh', now);
    expect(takeToolRunStart(db, 's1', 'stale')).toBeNull();
    expect(takeToolRunStart(db, 's1', 'fresh')).toBe(now);
  });
});
