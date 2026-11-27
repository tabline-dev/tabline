import type { DatabaseSync } from 'node:sqlite';
import { getCard, touchCard } from './cards.ts';
import * as column from './columns.ts';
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
  return db.prepare('SELECT * FROM note WHERE card_id = ? ORDER BY id').all(cardId).map(toNote);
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
