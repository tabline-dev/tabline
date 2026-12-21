import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SessionFileNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  getSessionFile,
  offerSessionFile,
  pathsWrittenByOtherSessionsSince,
  recordSessionFileChange,
  recordSessionFileWrite,
  sessionFilesOf,
} from '../src/session-files.ts';
import { recordSession } from '../src/sessions.ts';
import { sharedFileLinksOf, sharedFileNoteBody } from '../src/types.ts';
import { tempDatabase } from './temp-database.ts';

function databaseWithSession(sessionId = 's1'): DatabaseSync {
  const db = tempDatabase();
  recordSession(db, {
    id: sessionId,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  return db;
}

function backdate(db: DatabaseSync, path: string, at: string): void {
  db.prepare('UPDATE session_file SET first_seen_at = ?, last_changed_at = ? WHERE path = ?').run(
    at,
    at,
    path,
  );
}

describe('session files', () => {
  it('records a file the session wrote once, keeping when it was first seen and moving its last change', () => {
    const db = databaseWithSession();
    const first = recordSessionFileChange(db, 's1', '/work/app/report.md');
    backdate(db, '/work/app/report.md', '2026-01-01T00:00:00.000Z');
    const again = recordSessionFileChange(db, 's1', '/work/app/report.md');
    expect(again?.id).toBe(first?.id);
    expect(again?.firstSeenAt).toBe('2026-01-01T00:00:00.000Z');
    expect((again?.lastChangedAt ?? '') > '2026-01-01T00:00:00.000Z').toBe(true);
    expect(sessionFilesOf(db, 's1')).toHaveLength(1);
  });

  it('ignores a file written by a session the board has not seen', () => {
    const db = databaseWithSession();
    expect(recordSessionFileChange(db, 'unknown', '/work/app/a.md')).toBeNull();
    expect(sessionFilesOf(db, 'unknown')).toEqual([]);
  });

  it('lists the newest change first', () => {
    const db = databaseWithSession();
    recordSessionFileChange(db, 's1', '/work/app/old.md');
    recordSessionFileChange(db, 's1', '/work/app/new.md');
    backdate(db, '/work/app/old.md', '2026-01-01T00:00:00.000Z');
    expect(sessionFilesOf(db, 's1').map((file) => file.path)).toEqual([
      '/work/app/new.md',
      '/work/app/old.md',
    ]);
  });

  it('keeps a written file unoffered, and offering it later gives it a title and an offer time', () => {
    const db = databaseWithSession();
    const written = recordSessionFileChange(db, 's1', '/work/app/report.pdf');
    expect(written).toMatchObject({ title: null, offeredAt: null });
    const offered = offerSessionFile(db, 's1', '/work/app/report.pdf', 'Quarterly report');
    expect(offered.id).toBe(written?.id);
    expect(offered.title).toBe('Quarterly report');
    expect(offered.offeredAt).not.toBeNull();
  });

  it('offers a file the session never wrote, and writing it afterwards keeps the offer', () => {
    const db = databaseWithSession();
    const offered = offerSessionFile(db, 's1', '/etc/hostname', null);
    expect(offered).toMatchObject({ path: '/etc/hostname', title: null });
    expect(offered.offeredAt).not.toBeNull();
    recordSessionFileChange(db, 's1', '/etc/hostname');
    expect(getSessionFile(db, offered.id).offeredAt).toBe(offered.offeredAt);
  });

  it('throws SessionFileNotFound for an unknown id', () => {
    expect(() => getSessionFile(databaseWithSession(), 42)).toThrow(SessionFileNotFound);
  });

  it('names the files other sessions wrote with a write tool since a moment, not the files they only saw change', () => {
    const db = databaseWithSession('s1');
    recordSession(db, {
      id: 's2',
      projectId: ensureProject(db, '/work/app').id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    recordSessionFileWrite(db, 's2', '/work/app/before.md');
    db.prepare("UPDATE session_file SET written_at = '2026-01-01T00:00:00.000Z'").run();
    recordSessionFileWrite(db, 's2', '/work/app/written.md');
    recordSessionFileChange(db, 's2', '/work/app/seen.md');
    recordSessionFileWrite(db, 's1', '/work/app/own.md');
    expect([...pathsWrittenByOtherSessionsSince(db, 's1', '2026-06-01T00:00:00.000Z')]).toEqual([
      '/work/app/written.md',
    ]);
    expect(
      sessionFilesOf(db, 's2')
        .map((file) => file.path)
        .sort(),
    ).toEqual(['/work/app/before.md', '/work/app/seen.md', '/work/app/written.md']);
  });

  it('forgets the files of a session that is deleted', () => {
    const db = databaseWithSession();
    recordSessionFileChange(db, 's1', '/work/app/a.md');
    db.prepare('DELETE FROM session WHERE id = ?').run('s1');
    expect(db.prepare('SELECT count(*) AS count FROM session_file').get()).toEqual({ count: 0 });
  });
});

describe('the note link of a shared file', () => {
  it('names the file by its title and finds the link again in the note', () => {
    const body = sharedFileNoteBody('Quarterly report', 12);
    expect(sharedFileLinksOf(`Look: ${body} done`)).toEqual([
      { start: 6, end: 6 + body.length, title: 'Quarterly report', fileId: 12 },
    ]);
  });

  it('keeps square brackets and new lines of a title from breaking the link', () => {
    const body = sharedFileNoteBody('a [b]\nc', 3);
    expect(sharedFileLinksOf(body)).toEqual([
      { start: 0, end: body.length, title: 'a (b) c', fileId: 3 },
    ]);
  });

  it('finds no link in ordinary markdown links or other schemes', () => {
    expect(
      sharedFileLinksOf('[x](https://example.com) [y](tabline-file:0) [z](tabline-file:1x)'),
    ).toEqual([]);
  });
});
