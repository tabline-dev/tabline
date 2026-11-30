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

export function positionOfItem(db: DatabaseSync, cardId: number, itemId: number): number {
  const row = db
    .prepare('SELECT position FROM plan_item WHERE card_id = ? AND id = ?')
    .get(cardId, itemId);
  return column.integer(
    column.requireRow(row, () => new PlanItemNotFound(cardId, itemId, 'id')),
    'position',
  );
}

export function positionBeside(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  anchorId: number,
  side: 'before' | 'after',
): number {
  const from = positionOfItem(db, cardId, itemId);
  const anchor = positionOfItem(db, cardId, anchorId);
  if (from === anchor) return from;
  const wanted = side === 'before' ? anchor : anchor + 1;
  return from < wanted ? wanted - 1 : wanted;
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

export function movePlanItem(
  db: DatabaseSync,
  cardId: number,
  from: number,
  to: number,
): PlanItem[] {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const count = listPlanItems(db, cardId).length;
    for (const position of [from, to]) {
      if (position < 1 || position > count) throw new PlanItemNotFound(cardId, position);
    }
    if (from !== to) {
      const movingDown = from < to;
      const low = movingDown ? from + 1 : to;
      const high = movingDown ? to : from - 1;
      const shift = movingDown ? -1 : 1;
      db.prepare('UPDATE plan_item SET position = 0 WHERE card_id = ? AND position = ?').run(
        cardId,
        from,
      );
      db.prepare(
        'UPDATE plan_item SET position = -(position + ?) WHERE card_id = ? AND position BETWEEN ? AND ?',
      ).run(shift, cardId, low, high);
      db.prepare(
        'UPDATE plan_item SET position = -position WHERE card_id = ? AND position < 0',
      ).run(cardId);
      db.prepare('UPDATE plan_item SET position = ? WHERE card_id = ? AND position = 0').run(
        to,
        cardId,
      );
    }
    return listPlanItems(db, cardId);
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
