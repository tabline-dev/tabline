import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createCard } from '../src/cards.ts';
import { type HandoffKey, recordHandoff, takeHandoff } from '../src/handoff.ts';
import { schemaVersion, userVersion } from '../src/migrations.ts';
import { ensureProject } from '../src/projects.ts';
import { getSession, recordSession, setSessionState } from '../src/sessions.ts';
import { inTransaction } from '../src/transaction.ts';
import { openClosingDatabase, tempDatabase, tempDatabasePath } from './temp-database.ts';

const noTmux: HandoffKey = {
  processId: null,
  tmuxSocket: null,
  tmuxServerPid: null,
  tmuxTarget: null,
};

const withoutCardContext = 'ALTER TABLE session DROP COLUMN context_card_id;';
const withoutSessionTitles = `${withoutCardContext} ALTER TABLE session DROP COLUMN title; ALTER TABLE session DROP COLUMN title_kind; ALTER TABLE session DROP COLUMN claude_pid;`;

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
    expect(tables).toEqual(['card', 'note', 'plan_item', 'project', 'session', 'session_handoff']);
    expect(userVersion(db)).toBe(schemaVersion);
  });

  it('keeps the database in WAL mode so several processes can write', () => {
    expect(tempDatabase().prepare('PRAGMA journal_mode').get()?.['journal_mode']).toBe('wal');
  });

  it('opens an already migrated database without failing', () => {
    const path = tempDatabasePath();
    openClosingDatabase(path).close();
    expect(userVersion(openClosingDatabase(path))).toBe(schemaVersion);
  });
});

describe('upgrading a database from before tmux sockets were recorded', () => {
  it('keeps its sessions with no socket and their state', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%3',
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    setSessionState(before, 's1', 'working');
    before.exec(
      `${withoutSessionTitles} DROP TABLE session_handoff; ALTER TABLE session DROP COLUMN tmux_server_pid; ALTER TABLE session DROP COLUMN tmux_socket; PRAGMA user_version = 1;`,
    );
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 's1')).toMatchObject({
      tmuxTarget: '%3',
      tmuxSocket: null,
      tmuxServerPid: null,
      state: 'working',
    });
  });
});

describe('upgrading a database from before tmux server pids were recorded', () => {
  it('keeps its sessions with a socket and no server pid', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%3',
      tmuxSocket: '/tmp/tmux-1000/default',
      tmuxServerPid: 42,
      cardIdHint: null,
    });
    before.exec(
      `${withoutSessionTitles} DROP TABLE session_handoff; ALTER TABLE session DROP COLUMN tmux_server_pid; PRAGMA user_version = 2;`,
    );
    before.close();
    expect(getSession(openClosingDatabase(path), 's1')).toMatchObject({
      tmuxTarget: '%3',
      tmuxSocket: '/tmp/tmux-1000/default',
      tmuxServerPid: null,
    });
  });
});

describe('upgrading a database from before session handoffs existed', () => {
  it('adds the handoff table and keeps its cards', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(`${withoutSessionTitles} DROP TABLE session_handoff; PRAGMA user_version = 3;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    recordHandoff(after, { ...noTmux, processId: 7 }, 1);
    expect(takeHandoff(after, { ...noTmux, processId: 7 }, 60)).toBe(1);
  });
});

describe('upgrading a database from before session titles and process ids existed', () => {
  it('adds the title, its kind and the Claude Code process id to its sessions', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutSessionTitles} PRAGMA user_version = 4;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 's1')).toMatchObject({
      title: null,
      titleKind: null,
      claudePid: null,
    });
  });
});

describe('upgrading a database from before the card context was tracked', () => {
  it('adds the card a session last had in its context, unknown for existing sessions', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutCardContext} PRAGMA user_version = 5;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 's1').contextCardId).toBeNull();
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
