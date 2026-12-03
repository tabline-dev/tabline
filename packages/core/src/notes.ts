import type { DatabaseSync } from 'node:sqlite';
import { getCard, touchCard } from './cards.ts';
import * as column from './columns.ts';
import { NoteNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import type { Note } from './types.ts';

export function addNote(db: DatabaseSync, cardId: number, author: string, body: string): Note {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare('INSERT INTO note (card_id, author, body) VALUES (?, ?, ?) RETURNING *')
      .get(cardId, author, body);
    return toNote(column.requireRow(row, () => new TypeError('Note insert returned no row')));
  });
}

export function listNotes(db: DatabaseSync, cardId: number): Note[] {
  getCard(db, cardId);
  return db
    .prepare('SELECT * FROM note WHERE card_id = ? AND deleted_at IS NULL ORDER BY id')
    .all(cardId)
    .map(toNote);
}

export function deleteNote(db: DatabaseSync, cardId: number, noteId: number): Note {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare(
        `UPDATE note SET deleted_at = ${nowSql} WHERE card_id = ? AND id = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(cardId, noteId);
    return toNote(column.requireRow(row, () => new NoteNotFound(cardId, noteId)));
  });
}

export function restoreNote(db: DatabaseSync, cardId: number, noteId: number): Note {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare('UPDATE note SET deleted_at = NULL WHERE card_id = ? AND id = ? RETURNING *')
      .get(cardId, noteId);
    return toNote(column.requireRow(row, () => new NoteNotFound(cardId, noteId)));
  });
}

function toNote(row: column.Row): Note {
  return {
    id: column.integer(row, 'id'),
    cardId: column.integer(row, 'card_id'),
    author: column.text(row, 'author'),
    body: column.text(row, 'body'),
    createdAt: column.text(row, 'created_at'),
  };
}
