import type { DatabaseSync } from 'node:sqlite';
import { attachmentsOf, attachPendingFiles } from './attachments.ts';
import { getCard, touchCard } from './cards.ts';
import * as column from './columns.ts';
import { NoteNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import type { Note } from './types.ts';

export function addNote(
  db: DatabaseSync,
  cardId: number,
  author: string,
  body: string,
  attachmentIds: readonly number[] = [],
  requestId: string | null = null,
): Note {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = column.requireRow(
      db
        .prepare(
          'INSERT INTO note (card_id, author, body, request_id) VALUES (?, ?, ?, ?) RETURNING *',
        )
        .get(cardId, author, body, requestId),
      () => new TypeError('Note insert returned no row'),
    );
    attachPendingFiles(db, cardId, { kind: 'note', id: column.integer(row, 'id') }, attachmentIds);
    return toNote(db, row);
  });
}

export function noteOfRequest(db: DatabaseSync, cardId: number, requestId: string): Note | null {
  const row = db
    .prepare('SELECT * FROM note WHERE card_id = ? AND request_id = ?')
    .get(cardId, requestId);
  return row === undefined ? null : toNote(db, row);
}

export function listNotes(db: DatabaseSync, cardId: number): Note[] {
  getCard(db, cardId);
  return db
    .prepare('SELECT * FROM note WHERE card_id = ? AND deleted_at IS NULL ORDER BY id')
    .all(cardId)
    .map((row) => toNote(db, row));
}

export function deleteNote(db: DatabaseSync, cardId: number, noteId: number): Note {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare(
        `UPDATE note SET deleted_at = ${nowSql} WHERE card_id = ? AND id = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(cardId, noteId);
    return toNote(
      db,
      column.requireRow(row, () => new NoteNotFound(cardId, noteId)),
    );
  });
}

export function restoreNote(db: DatabaseSync, cardId: number, noteId: number): Note {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare('UPDATE note SET deleted_at = NULL WHERE card_id = ? AND id = ? RETURNING *')
      .get(cardId, noteId);
    return toNote(
      db,
      column.requireRow(row, () => new NoteNotFound(cardId, noteId)),
    );
  });
}

function toNote(db: DatabaseSync, row: column.Row): Note {
  const id = column.integer(row, 'id');
  return {
    id,
    cardId: column.integer(row, 'card_id'),
    author: column.text(row, 'author'),
    body: column.text(row, 'body'),
    createdAt: column.text(row, 'created_at'),
    attachments: attachmentsOf(db, { kind: 'note', id }),
  };
}
