import type { DatabaseSync } from 'node:sqlite';
import { attachmentsOf, attachPendingFiles } from './attachments.ts';
import { getCard, touchCard } from './cards.ts';
import * as column from './columns.ts';
import { PlanItemAlreadyDone, PlanItemNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import { type PlanItem, userAuthor } from './types.ts';

export function listPlanItems(db: DatabaseSync, cardId: number): PlanItem[] {
  getCard(db, cardId);
  return db
    .prepare('SELECT * FROM plan_item WHERE card_id = ? AND deleted_at IS NULL ORDER BY position')
    .all(cardId)
    .map((row) => toPlanItem(db, row));
}

export function positionOfItem(db: DatabaseSync, cardId: number, itemId: number): number {
  const row = db
    .prepare('SELECT position FROM plan_item WHERE card_id = ? AND id = ? AND deleted_at IS NULL')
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

export function addPlanItem(
  db: DatabaseSync,
  cardId: number,
  itemText: string,
  addedBy: string = userAuthor,
  attachmentIds: readonly number[] = [],
  requestId: string | null = null,
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare(
        `INSERT INTO plan_item (card_id, position, text, added_by, awaiting_send, request_id)
         VALUES (?1,
           (SELECT coalesce(max(position), 0) + 1 FROM plan_item WHERE card_id = ?1 AND deleted_at IS NULL),
           ?2, ?3,
           (SELECT card.auto_send = 1 AND NOT EXISTS (
              SELECT 1 FROM session WHERE session.card_id = ?1 AND session.id = ?3)
            FROM card WHERE card.id = ?1),
           ?4)
         RETURNING *`,
      )
      .get(cardId, itemText, addedBy, requestId);
    const added = column.requireRow(row, () => new TypeError('Plan item insert returned no row'));
    attachPendingFiles(
      db,
      cardId,
      { kind: 'plan-item', id: column.integer(added, 'id') },
      attachmentIds,
    );
    return toPlanItem(db, added);
  });
}

export function planItemOfRequest(
  db: DatabaseSync,
  cardId: number,
  requestId: string,
): PlanItem | null {
  const row = db
    .prepare('SELECT * FROM plan_item WHERE card_id = ? AND request_id = ?')
    .get(cardId, requestId);
  return row === undefined ? null : toPlanItem(db, row);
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
            `UPDATE plan_item SET done = 1, done_at = ${nowSql}, done_by = ?, started_at = NULL, awaiting_send = 0 WHERE card_id = ? AND position = ? AND deleted_at IS NULL RETURNING *`,
          )
          .get(by, cardId, position)
      : db
          .prepare(
            'UPDATE plan_item SET done = 0, done_at = NULL, done_by = NULL WHERE card_id = ? AND position = ? AND deleted_at IS NULL RETURNING *',
          )
          .get(cardId, position);
    return toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, position)),
    );
  });
}

export type StartedSteps = 'only-this' | 'alongside-others';

export function startPlanItem(
  db: DatabaseSync,
  cardId: number,
  position: number,
  started: StartedSteps = 'only-this',
): PlanItem {
  return inTransaction(db, () => {
    const done = db
      .prepare(
        'SELECT 1 FROM plan_item WHERE card_id = ? AND position = ? AND done = 1 AND deleted_at IS NULL',
      )
      .get(cardId, position);
    if (done !== undefined) throw new PlanItemAlreadyDone(cardId, position);
    touchCard(db, cardId);
    if (started === 'only-this') {
      db.prepare('UPDATE plan_item SET started_at = NULL WHERE card_id = ?').run(cardId);
    }
    const row = db
      .prepare(
        `UPDATE plan_item SET started_at = ${nowSql} WHERE card_id = ? AND position = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(cardId, position);
    return toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, position)),
    );
  });
}

export function forgetStepStart(db: DatabaseSync, cardId: number, itemId: number): void {
  db.prepare('UPDATE plan_item SET started_at = NULL WHERE card_id = ? AND id = ?').run(
    cardId,
    itemId,
  );
}

export function cardsWithStepsAwaitingSend(db: DatabaseSync): number[] {
  return db
    .prepare(
      `SELECT DISTINCT card_id FROM plan_item
       WHERE awaiting_send = 1 AND done = 0 AND deleted_at IS NULL ORDER BY card_id`,
    )
    .all()
    .map((row) => column.integer(row, 'card_id'));
}

export function stepsAwaitingSend(db: DatabaseSync, cardId: number): PlanItem[] {
  return db
    .prepare(
      `SELECT * FROM plan_item WHERE card_id = ? AND awaiting_send = 1 AND done = 0
       AND deleted_at IS NULL ORDER BY position`,
    )
    .all(cardId)
    .map((row) => toPlanItem(db, row));
}

export function markStepsSent(db: DatabaseSync, cardId: number, itemIds: readonly number[]): void {
  const markSent = db.prepare(
    'UPDATE plan_item SET awaiting_send = 0 WHERE card_id = ? AND id = ?',
  );
  inTransaction(db, () => {
    for (const itemId of itemIds) markSent.run(cardId, itemId);
  });
}

export function editPlanItem(
  db: DatabaseSync,
  cardId: number,
  position: number,
  itemText: string,
  by: string,
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare(
        `UPDATE plan_item SET text = ?, edited_at = ${nowSql}, edited_by = ? WHERE card_id = ? AND position = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(itemText, by, cardId, position);
    return toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, position)),
    );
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
      db.prepare(
        'UPDATE plan_item SET position = 0 WHERE card_id = ? AND position = ? AND deleted_at IS NULL',
      ).run(cardId, from);
      shiftShownItems(db, cardId, shift, low, high);
      db.prepare(
        'UPDATE plan_item SET position = ? WHERE card_id = ? AND position = 0 AND deleted_at IS NULL',
      ).run(to, cardId);
    }
    return listPlanItems(db, cardId);
  });
}

export function deletePlanItem(db: DatabaseSync, cardId: number, itemId: number): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const position = positionOfItem(db, cardId, itemId);
    const row = db
      .prepare(`UPDATE plan_item SET deleted_at = ${nowSql} WHERE id = ? RETURNING *`)
      .get(itemId);
    shiftShownItems(db, cardId, -1, position + 1, Number.MAX_SAFE_INTEGER);
    return toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, itemId, 'id')),
    );
  });
}

export function restorePlanItem(db: DatabaseSync, cardId: number, itemId: number): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = column.requireRow(
      db.prepare('SELECT * FROM plan_item WHERE card_id = ? AND id = ?').get(cardId, itemId),
      () => new PlanItemNotFound(cardId, itemId, 'id'),
    );
    if (column.nullableText(row, 'deleted_at') === null) return toPlanItem(db, row);
    const shownCount = listPlanItems(db, cardId).length;
    const position = Math.min(column.integer(row, 'position'), shownCount + 1);
    shiftShownItems(db, cardId, 1, position, Number.MAX_SAFE_INTEGER);
    const restored = db
      .prepare('UPDATE plan_item SET deleted_at = NULL, position = ? WHERE id = ? RETURNING *')
      .get(position, itemId);
    return toPlanItem(
      db,
      column.requireRow(restored, () => new PlanItemNotFound(cardId, itemId, 'id')),
    );
  });
}

function shiftShownItems(
  db: DatabaseSync,
  cardId: number,
  shift: number,
  low: number,
  high: number,
): void {
  db.prepare(
    'UPDATE plan_item SET position = -(position + ?) WHERE card_id = ? AND position BETWEEN ? AND ? AND deleted_at IS NULL',
  ).run(shift, cardId, low, high);
  db.prepare(
    'UPDATE plan_item SET position = -position WHERE card_id = ? AND position < 0 AND deleted_at IS NULL',
  ).run(cardId);
}

function toPlanItem(db: DatabaseSync, row: column.Row): PlanItem {
  const id = column.integer(row, 'id');
  return {
    id,
    cardId: column.integer(row, 'card_id'),
    position: column.integer(row, 'position'),
    text: column.text(row, 'text'),
    done: column.integer(row, 'done') === 1,
    doneAt: column.nullableText(row, 'done_at'),
    doneBy: column.nullableText(row, 'done_by'),
    startedAt: column.nullableText(row, 'started_at'),
    addedBy: column.text(row, 'added_by'),
    editedAt: column.nullableText(row, 'edited_at'),
    editedBy: column.nullableText(row, 'edited_by'),
    attachments: attachmentsOf(db, { kind: 'plan-item', id }),
  };
}
