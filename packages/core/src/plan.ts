import type { DatabaseSync } from 'node:sqlite';
import { getCard, touchCard } from './cards.ts';
import * as column from './columns.ts';
import { PlanItemNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import type { PlanItem } from './types.ts';

export function listPlanItems(db: DatabaseSync, cardId: number): PlanItem[] {
  getCard(db, cardId);
  return db
    .prepare('SELECT * FROM plan_item WHERE card_id = ? ORDER BY position')
    .all(cardId)
    .map(toPlanItem);
}

export function addPlanItem(db: DatabaseSync, cardId: number, itemText: string): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare(
        `INSERT INTO plan_item (card_id, position, text)
         VALUES (?, (SELECT coalesce(max(position), 0) + 1 FROM plan_item WHERE card_id = ?), ?)
         RETURNING *`,
      )
      .get(cardId, cardId, itemText);
    return toPlanItem(
      column.requireRow(row, () => new TypeError('Plan item insert returned no row')),
    );
  });
}

export function setPlanItemDone(
  db: DatabaseSync,
  cardId: number,
  position: number,
  done: boolean,
  by: string,
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = done
      ? db
          .prepare(
            `UPDATE plan_item SET done = 1, done_at = ${nowSql}, done_by = ? WHERE card_id = ? AND position = ? RETURNING *`,
          )
          .get(by, cardId, position)
      : db
          .prepare(
            'UPDATE plan_item SET done = 0, done_at = NULL, done_by = NULL WHERE card_id = ? AND position = ? RETURNING *',
          )
          .get(cardId, position);
    return toPlanItem(column.requireRow(row, () => new PlanItemNotFound(cardId, position)));
  });
}

export function editPlanItem(
  db: DatabaseSync,
  cardId: number,
  position: number,
  itemText: string,
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare('UPDATE plan_item SET text = ? WHERE card_id = ? AND position = ? RETURNING *')
      .get(itemText, cardId, position);
    return toPlanItem(column.requireRow(row, () => new PlanItemNotFound(cardId, position)));
  });
}

function toPlanItem(row: column.Row): PlanItem {
  return {
    id: column.integer(row, 'id'),
    cardId: column.integer(row, 'card_id'),
    position: column.integer(row, 'position'),
    text: column.text(row, 'text'),
    done: column.integer(row, 'done') === 1,
    doneAt: column.nullableText(row, 'done_at'),
    doneBy: column.nullableText(row, 'done_by'),
  };
}
