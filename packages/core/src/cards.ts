import type { DatabaseSync } from 'node:sqlite';
import { recordCardEvent } from './card-history.ts';
import * as column from './columns.ts';
import { recordCardCreatedByDevice } from './device-permissions.ts';
import { CardNotEmpty, CardNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import {
  type Card,
  type CardCreator,
  type CardStatus,
  cardCreators,
  cardStatuses,
  deviceAuthor,
  userAuthor,
} from './types.ts';

export interface NewCard {
  readonly projectId: number;
  readonly title: string;
  readonly description?: string;
  readonly createdBy: CardCreator;
  readonly items?: readonly string[];
  readonly createdByDevice?: number;
  readonly author?: string;
}

function authorOfDevice(deviceId: number | undefined): string {
  return deviceId === undefined ? userAuthor : deviceAuthor(deviceId);
}

export function createCard(db: DatabaseSync, input: NewCard): Card {
  return inTransaction(db, () => {
    const row = db
      .prepare(
        'INSERT INTO card (project_id, title, description, created_by) VALUES (?, ?, ?, ?) RETURNING id',
      )
      .get(input.projectId, input.title, input.description ?? '', input.createdBy);
    const cardId = column.integer(
      column.requireRow(row, () => new TypeError('Card insert returned no row')),
      'id',
    );
    if (input.createdByDevice !== undefined) {
      recordCardCreatedByDevice(db, cardId, input.createdByDevice);
    }
    const author = input.author ?? authorOfDevice(input.createdByDevice);
    const listId = column.integer(
      column.requireRow(
        db
          .prepare(
            "INSERT INTO plan_list (card_id, name, position) VALUES (?, 'Main', 1) RETURNING id",
          )
          .get(cardId),
        () => new TypeError('Plan list insert returned no row'),
      ),
      'id',
    );
    db.prepare('UPDATE card SET working_list_id = ? WHERE id = ?').run(listId, cardId);
    const insertItem = db.prepare(
      'INSERT INTO plan_item (card_id, list_id, position, text, added_by) VALUES (?, ?, ?, ?, ?)',
    );
    (input.items ?? []).forEach((itemText, index) => {
      insertItem.run(cardId, listId, index + 1, itemText, author);
    });
    recordCardEvent(db, cardId, {
      by: author,
      action: 'added',
      subject: 'card',
      text: input.title,
    });
    return getCard(db, cardId);
  });
}

export function getCard(db: DatabaseSync, cardId: number): Card {
  const row = db.prepare('SELECT * FROM card WHERE id = ?').get(cardId);
  return toCard(column.requireRow(row, () => new CardNotFound(cardId)));
}

export function cardExists(db: DatabaseSync, cardId: number): boolean {
  return db.prepare('SELECT 1 FROM card WHERE id = ?').get(cardId) !== undefined;
}

export function deleteEmptyCard(db: DatabaseSync, cardId: number): void {
  inTransaction(db, () => {
    if (getCard(db, cardId).description !== '') throw new CardNotEmpty(cardId);
    const inUse = db
      .prepare(
        `SELECT 1 FROM plan_item WHERE card_id = ?1 AND deleted_at IS NULL
         UNION ALL SELECT 1 FROM note WHERE card_id = ?1 AND deleted_at IS NULL
         UNION ALL SELECT 1 FROM session WHERE card_id = ?1
         LIMIT 1`,
      )
      .get(cardId);
    if (inUse !== undefined) throw new CardNotEmpty(cardId);
    db.prepare('DELETE FROM card WHERE id = ?').run(cardId);
  });
}

export function setCardStatus(db: DatabaseSync, cardId: number, status: CardStatus): Card {
  const row = db
    .prepare(`UPDATE card SET status = ?, updated_at = ${nowSql} WHERE id = ? RETURNING *`)
    .get(status, cardId);
  return toCard(column.requireRow(row, () => new CardNotFound(cardId)));
}

export interface CardChanges {
  readonly title?: string;
  readonly description?: string;
  readonly status?: CardStatus;
  readonly autoSend?: boolean;
  readonly pauseAtPercent?: number | null;
}

export function updateCard(db: DatabaseSync, cardId: number, changes: CardChanges): Card {
  return inTransaction(db, () => {
    const autoSend = changes.autoSend === undefined ? null : Number(changes.autoSend);
    const pauseAtPercentGiven = Number(changes.pauseAtPercent !== undefined);
    const row = db
      .prepare(
        `UPDATE card SET title = coalesce(?, title), description = coalesce(?, description),
         status = coalesce(?, status), auto_send = coalesce(?, auto_send),
         pause_at_percent = CASE WHEN ? THEN ? ELSE pause_at_percent END, updated_at = ${nowSql}
         WHERE id = ? RETURNING *`,
      )
      .get(
        changes.title ?? null,
        changes.description ?? null,
        changes.status ?? null,
        autoSend,
        pauseAtPercentGiven,
        changes.pauseAtPercent ?? null,
        cardId,
      );
    const card = toCard(column.requireRow(row, () => new CardNotFound(cardId)));
    if (!card.autoSend) {
      db.prepare('UPDATE plan_item SET awaiting_send = 0 WHERE card_id = ?').run(cardId);
    }
    return card;
  });
}

export function touchCard(db: DatabaseSync, cardId: number): void {
  const result = db.prepare(`UPDATE card SET updated_at = ${nowSql} WHERE id = ?`).run(cardId);
  if (Number(result.changes) === 0) throw new CardNotFound(cardId);
}

export function toCard(row: column.Row): Card {
  return {
    id: column.integer(row, 'id'),
    projectId: column.integer(row, 'project_id'),
    title: column.text(row, 'title'),
    description: column.text(row, 'description'),
    status: column.oneOf(row, 'status', cardStatuses),
    createdBy: column.oneOf(row, 'created_by', cardCreators),
    createdAt: column.text(row, 'created_at'),
    updatedAt: column.text(row, 'updated_at'),
    autoSend: column.integer(row, 'auto_send') === 1,
    pauseAtPercent: column.nullableInteger(row, 'pause_at_percent'),
  };
}
