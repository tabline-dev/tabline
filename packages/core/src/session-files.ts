import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { SessionFileNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import type { SessionFile } from './types.ts';

export function recordSessionFileChange(
  db: DatabaseSync,
  sessionId: string,
  path: string,
): SessionFile | null {
  const row = db
    .prepare(
      `INSERT INTO session_file (session_id, path)
       SELECT id, ? FROM session WHERE id = ?
       ON CONFLICT (session_id, path) DO UPDATE SET last_changed_at = ${nowSql}
       RETURNING *`,
    )
    .get(path, sessionId);
  return row === undefined ? null : toSessionFile(row);
}

export function recordSessionFileWrite(
  db: DatabaseSync,
  sessionId: string,
  path: string,
): SessionFile | null {
  const row = db
    .prepare(
      `INSERT INTO session_file (session_id, path, written_at)
       SELECT id, ?, ${nowSql} FROM session WHERE id = ?
       ON CONFLICT (session_id, path) DO UPDATE
         SET last_changed_at = ${nowSql}, written_at = excluded.written_at
       RETURNING *`,
    )
    .get(path, sessionId);
  return row === undefined ? null : toSessionFile(row);
}

export function pathsWrittenByOtherSessionsSince(
  db: DatabaseSync,
  sessionId: string,
  since: string,
): Set<string> {
  return new Set(
    db
      .prepare(
        'SELECT DISTINCT path FROM session_file WHERE session_id != ? AND written_at >= ? ORDER BY path',
      )
      .all(sessionId, since)
      .map((row) => column.text(row, 'path')),
  );
}

export function offerSessionFile(
  db: DatabaseSync,
  sessionId: string,
  path: string,
  title: string | null,
): SessionFile {
  const row = db
    .prepare(
      `INSERT INTO session_file (session_id, path, title, offered_at)
       VALUES (?, ?, ?, ${nowSql})
       ON CONFLICT (session_id, path) DO UPDATE
         SET title = excluded.title, offered_at = excluded.offered_at
       RETURNING *`,
    )
    .get(sessionId, path, title);
  return toSessionFile(
    column.requireRow(row, () => new TypeError('Session file insert returned no row')),
  );
}

export function getSessionFile(db: DatabaseSync, fileId: number): SessionFile {
  const row = db.prepare('SELECT * FROM session_file WHERE id = ?').get(fileId);
  return toSessionFile(column.requireRow(row, () => new SessionFileNotFound(fileId)));
}

export function sessionFilePath(db: DatabaseSync, fileId: number): string | null {
  const row = db.prepare('SELECT path FROM session_file WHERE id = ?').get(fileId);
  return row === undefined ? null : column.text(row, 'path');
}

export function sessionFilesOf(db: DatabaseSync, sessionId: string): SessionFile[] {
  return db
    .prepare(
      'SELECT * FROM session_file WHERE session_id = ? ORDER BY last_changed_at DESC, id DESC',
    )
    .all(sessionId)
    .map(toSessionFile);
}

export function sessionFilesNotOffered(db: DatabaseSync, sessionId: string): SessionFile[] {
  return db
    .prepare(
      `SELECT * FROM session_file
       WHERE session_id = ? AND offered_at IS NULL AND share_reminded_at IS NULL
       ORDER BY last_changed_at DESC, id DESC`,
    )
    .all(sessionId)
    .map(toSessionFile);
}

export function remindToShare(db: DatabaseSync, fileId: number): void {
  db.prepare(`UPDATE session_file SET share_reminded_at = ${nowSql} WHERE id = ?`).run(fileId);
}

function toSessionFile(row: column.Row): SessionFile {
  return {
    id: column.integer(row, 'id'),
    sessionId: column.text(row, 'session_id'),
    path: column.text(row, 'path'),
    title: column.nullableText(row, 'title'),
    offeredAt: column.nullableText(row, 'offered_at'),
    firstSeenAt: column.text(row, 'first_seen_at'),
    lastChangedAt: column.text(row, 'last_changed_at'),
  };
}
