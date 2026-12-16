import type { DatabaseSync } from 'node:sqlite';
import { attachmentsOf, attachPendingFiles } from './attachments.ts';
import { listNameAmongSeveral, type NewCardEvent, recordCardEvent } from './card-history.ts';
import { getCard, touchCard } from './cards.ts';
import * as column from './columns.ts';
import { DoneStepNotPausable, PlanItemAlreadyDone, PlanItemNotFound } from './errors.ts';
import { getPlanList, workingListIdOf } from './plan-lists.ts';
import { nowSql } from './sql.ts';
import type { SettableStepStatus } from './step-status.ts';
import { recordSubstepSent, substepsOf } from './substeps.ts';
import { inTransaction } from './transaction.ts';
import { type PlanItem, userAuthor } from './types.ts';

export function listPlanItems(db: DatabaseSync, cardId: number): PlanItem[] {
  getCard(db, cardId);
  return db
    .prepare(
      `SELECT plan_item.* FROM plan_item JOIN plan_list ON plan_list.id = plan_item.list_id
       WHERE plan_item.card_id = ? AND plan_item.deleted_at IS NULL
       ORDER BY plan_list.position, plan_item.position`,
    )
    .all(cardId)
    .map((row) => toPlanItem(db, row));
}

export function stepsOfList(db: DatabaseSync, cardId: number, listId: number): PlanItem[] {
  getPlanList(db, cardId, listId);
  return db
    .prepare('SELECT * FROM plan_item WHERE list_id = ? AND deleted_at IS NULL ORDER BY position')
    .all(listId)
    .map((row) => toPlanItem(db, row));
}

function recordStepEvent(
  db: DatabaseSync,
  step: PlanItem,
  event: Pick<NewCardEvent, 'by' | 'action' | 'before'>,
): void {
  recordCardEvent(db, step.cardId, {
    ...event,
    subject: 'step',
    text: step.text,
    place: String(step.position),
    list: listNameAmongSeveral(db, step.listId),
  });
}

function recorded(
  db: DatabaseSync,
  step: PlanItem,
  event: Pick<NewCardEvent, 'by' | 'action' | 'before'>,
): PlanItem {
  recordStepEvent(db, step, event);
  return step;
}

export interface StepPlace {
  readonly listId: number;
  readonly position: number;
}

export function placeOfItem(db: DatabaseSync, cardId: number, itemId: number): StepPlace {
  const row = column.requireRow(
    db
      .prepare(
        'SELECT list_id, position FROM plan_item WHERE card_id = ? AND id = ? AND deleted_at IS NULL',
      )
      .get(cardId, itemId),
    () => new PlanItemNotFound(cardId, itemId, 'id'),
  );
  return { listId: column.integer(row, 'list_id'), position: column.integer(row, 'position') };
}

export function positionOfItem(db: DatabaseSync, cardId: number, itemId: number): number {
  return placeOfItem(db, cardId, itemId).position;
}

export function positionBeside(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  anchorId: number,
  side: 'before' | 'after',
): number {
  const from = placeOfItem(db, cardId, itemId);
  const anchorPlace = placeOfItem(db, cardId, anchorId);
  if (anchorPlace.listId !== from.listId) throw new PlanItemNotFound(cardId, anchorId, 'id');
  const anchor = anchorPlace.position;
  if (from.position === anchor) return anchor;
  const wanted = side === 'before' ? anchor : anchor + 1;
  return from.position < wanted ? wanted - 1 : wanted;
}

export interface NewStepOptions {
  readonly attachmentIds?: readonly number[];
  readonly requestId?: string | null;
  readonly listId?: number;
}

export function addPlanItem(
  db: DatabaseSync,
  cardId: number,
  itemText: string,
  addedBy: string = userAuthor,
  options: NewStepOptions = {},
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const listId = options.listId ?? workingListIdOf(db, cardId);
    getPlanList(db, cardId, listId);
    const row = db
      .prepare(
        `INSERT INTO plan_item (card_id, list_id, position, text, added_by, awaiting_send, request_id)
         VALUES (?1, ?5,
           (SELECT coalesce(max(position), 0) + 1 FROM plan_item WHERE list_id = ?5 AND deleted_at IS NULL),
           ?2, ?3,
           (SELECT card.auto_send = 1 AND card.working_list_id = ?5 AND NOT EXISTS (
              SELECT 1 FROM session WHERE session.card_id = ?1 AND session.id = ?3)
            FROM card WHERE card.id = ?1),
           ?4)
         RETURNING *`,
      )
      .get(cardId, itemText, addedBy, options.requestId ?? null, listId);
    const added = column.requireRow(row, () => new TypeError('Plan item insert returned no row'));
    attachPendingFiles(
      db,
      cardId,
      { kind: 'plan-item', id: column.integer(added, 'id') },
      options.attachmentIds ?? [],
    );
    return recorded(db, toPlanItem(db, added), { by: addedBy, action: 'added' });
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
  listId: number = workingListIdOf(db, cardId),
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const wasDone = isDoneAt(db, cardId, listId, position);
    const row = done
      ? db
          .prepare(
            `UPDATE plan_item SET done_unseen = CASE WHEN done = 1 THEN done_unseen ELSE 1 END, done = 1, done_at = ${nowSql}, done_by = ?, started_at = NULL, paused_at = NULL, taken_at = ${nowSql}, awaiting_send = 0 WHERE card_id = ? AND list_id = ? AND position = ? AND deleted_at IS NULL RETURNING *`,
          )
          .get(by, cardId, listId, position)
      : db
          .prepare(
            'UPDATE plan_item SET done = 0, done_unseen = 0, done_at = NULL, done_by = NULL WHERE card_id = ? AND list_id = ? AND position = ? AND deleted_at IS NULL RETURNING *',
          )
          .get(cardId, listId, position);
    const step = toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, position)),
    );
    if (done !== wasDone) recordStepEvent(db, step, { by, action: done ? 'checked' : 'unchecked' });
    return step;
  });
}

function isDoneAt(db: DatabaseSync, cardId: number, listId: number, position: number): boolean {
  const done = db
    .prepare(
      'SELECT 1 FROM plan_item WHERE card_id = ? AND list_id = ? AND position = ? AND done = 1 AND deleted_at IS NULL',
    )
    .get(cardId, listId, position);
  return done !== undefined;
}

export function markDoneStepsSeen(
  db: DatabaseSync,
  cardId: number,
  itemIds: readonly number[],
): void {
  const mark = db.prepare('UPDATE plan_item SET done_unseen = 0 WHERE card_id = ? AND id = ?');
  inTransaction(db, () => {
    for (const itemId of itemIds) mark.run(cardId, itemId);
  });
}

export type StartedSteps = 'only-this' | 'alongside-others';

export function startPlanItem(
  db: DatabaseSync,
  cardId: number,
  position: number,
  started: StartedSteps = 'only-this',
  listId: number = workingListIdOf(db, cardId),
  by: string = userAuthor,
): PlanItem {
  return inTransaction(db, () => {
    if (isDoneAt(db, cardId, listId, position)) throw new PlanItemAlreadyDone(cardId, position);
    touchCard(db, cardId);
    if (started === 'only-this') {
      db.prepare('UPDATE plan_item SET started_at = NULL WHERE card_id = ?').run(cardId);
    }
    const row = db
      .prepare(
        `UPDATE plan_item SET started_at = ${nowSql}, taken_at = ${nowSql}, paused_at = NULL WHERE card_id = ? AND list_id = ? AND position = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(cardId, listId, position);
    const step = toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, position)),
    );
    return recorded(db, step, { by, action: 'started' });
  });
}

const openStatusActions = {
  waiting: 'returned',
  'in-progress': 'started',
  paused: 'paused',
} as const;

const openStatusChanges: Readonly<Record<Exclude<SettableStepStatus, 'done'>, string>> = {
  waiting: `started_at = NULL, paused_at = NULL,
    sent_at = CASE WHEN paused_at IS NULL THEN NULL ELSE sent_at END`,
  'in-progress': `started_at = coalesce(started_at, ${nowSql}),
    taken_at = CASE WHEN started_at IS NULL THEN ${nowSql} ELSE taken_at END, paused_at = NULL, awaiting_send = 0`,
  paused: `paused_at = coalesce(paused_at, ${nowSql})`,
};

export function setStepStatus(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  status: SettableStepStatus,
  by: string,
): PlanItem {
  return inTransaction(db, () => {
    const { listId, position } = placeOfItem(db, cardId, itemId);
    if (status === 'done') return setPlanItemDone(db, cardId, position, true, by, listId);
    if (status === 'paused' && column.integer(itemRow(db, cardId, itemId), 'done') === 1) {
      throw new DoneStepNotPausable(cardId, position);
    }
    touchCard(db, cardId);
    const wasDone = isDoneAt(db, cardId, listId, position);
    db.prepare(
      `UPDATE plan_item SET done = 0, done_unseen = 0, done_at = NULL, done_by = NULL, ${openStatusChanges[status]} WHERE id = ?`,
    ).run(itemId);
    const action = wasDone && status === 'waiting' ? 'unchecked' : openStatusActions[status];
    return recorded(db, toPlanItem(db, itemRow(db, cardId, itemId)), { by, action });
  });
}

export function resumeStep(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  by: string = userAuthor,
): PlanItem {
  return inTransaction(db, () => {
    itemRow(db, cardId, itemId);
    touchCard(db, cardId);
    db.prepare('UPDATE plan_item SET paused_at = NULL WHERE id = ?').run(itemId);
    return recorded(db, toPlanItem(db, itemRow(db, cardId, itemId)), { by, action: 'resumed' });
  });
}

export function forgetStepStart(db: DatabaseSync, cardId: number, itemId: number): void {
  db.prepare(
    'UPDATE plan_item SET started_at = NULL, sent_at = NULL WHERE card_id = ? AND id = ?',
  ).run(cardId, itemId);
}

export function cardsWithStepsAwaitingSend(db: DatabaseSync): number[] {
  return db
    .prepare(
      `SELECT DISTINCT plan_item.card_id FROM plan_item JOIN card ON card.id = plan_item.card_id
       WHERE plan_item.awaiting_send = 1 AND plan_item.done = 0 AND plan_item.deleted_at IS NULL
         AND plan_item.paused_at IS NULL AND plan_item.list_id = card.working_list_id
       ORDER BY plan_item.card_id`,
    )
    .all()
    .map((row) => column.integer(row, 'card_id'));
}

export function stepsAwaitingSend(db: DatabaseSync, cardId: number): PlanItem[] {
  return db
    .prepare(
      `SELECT plan_item.* FROM plan_item JOIN card ON card.id = plan_item.card_id
       WHERE plan_item.card_id = ? AND plan_item.awaiting_send = 1 AND plan_item.done = 0
         AND plan_item.deleted_at IS NULL AND plan_item.paused_at IS NULL AND plan_item.list_id = card.working_list_id
       ORDER BY plan_item.position`,
    )
    .all(cardId)
    .map((row) => toPlanItem(db, row));
}

export function markStepsSent(
  db: DatabaseSync,
  cardId: number,
  itemIds: readonly number[],
  by: string | null = null,
): void {
  const markSent = db.prepare(
    `UPDATE plan_item SET awaiting_send = 0,
       sent_at = CASE WHEN started_at IS NULL THEN ${nowSql} ELSE sent_at END
     WHERE card_id = ? AND id = ?`,
  );
  inTransaction(db, () => {
    for (const itemId of itemIds) {
      markSent.run(cardId, itemId);
      if (by !== null) {
        recordStepEvent(db, toPlanItem(db, itemRow(db, cardId, itemId)), { by, action: 'sent' });
      }
    }
  });
}

export function queueSteps(
  db: DatabaseSync,
  cardId: number,
  positions: readonly number[],
  listId: number = workingListIdOf(db, cardId),
): PlanItem[] {
  return inTransaction(db, () => {
    const queued = positions.map((position) => {
      const step = stepsOfList(db, cardId, listId).find((shown) => shown.position === position);
      if (step === undefined) throw new PlanItemNotFound(cardId, position);
      if (step.done) throw new PlanItemAlreadyDone(cardId, position);
      return step;
    });
    touchCard(db, cardId);
    markStepsSent(
      db,
      cardId,
      queued.map((step) => step.id),
    );
    return queued;
  });
}

export function markSubstepsSent(
  db: DatabaseSync,
  cardId: number,
  stepId: number,
  substepIds: readonly number[],
  by: string,
): void {
  inTransaction(db, () => {
    markStepsSent(db, cardId, [stepId]);
    for (const substepId of substepIds) recordSubstepSent(db, cardId, substepId, by);
  });
}

export function editPlanItem(
  db: DatabaseSync,
  cardId: number,
  position: number,
  itemText: string,
  by: string,
  listId: number = workingListIdOf(db, cardId),
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const before = stepsOfList(db, cardId, listId).find((step) => step.position === position)?.text;
    const row = db
      .prepare(
        `UPDATE plan_item SET text = ?, edited_at = ${nowSql}, edited_by = ? WHERE card_id = ? AND list_id = ? AND position = ? AND deleted_at IS NULL RETURNING *`,
      )
      .get(itemText, by, cardId, listId, position);
    const step = toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, position)),
    );
    if (before !== undefined && before !== itemText) {
      recordStepEvent(db, step, { by, action: 'edited', before });
    }
    return step;
  });
}

export function movePlanItem(
  db: DatabaseSync,
  cardId: number,
  from: number,
  to: number,
  listId: number = workingListIdOf(db, cardId),
  by: string = userAuthor,
): PlanItem[] {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const count = stepsOfList(db, cardId, listId).length;
    for (const position of [from, to]) {
      if (position < 1 || position > count) throw new PlanItemNotFound(cardId, position);
    }
    if (from !== to) {
      const movingDown = from < to;
      const low = movingDown ? from + 1 : to;
      const high = movingDown ? to : from - 1;
      const shift = movingDown ? -1 : 1;
      db.prepare(
        'UPDATE plan_item SET position = 0 WHERE list_id = ? AND position = ? AND deleted_at IS NULL',
      ).run(listId, from);
      shiftShownItems(db, listId, shift, low, high);
      db.prepare(
        'UPDATE plan_item SET position = ? WHERE list_id = ? AND position = 0 AND deleted_at IS NULL',
      ).run(to, listId);
    }
    const steps = stepsOfList(db, cardId, listId);
    const moved = steps.find((step) => step.position === to);
    if (from !== to && moved !== undefined) {
      recordStepEvent(db, moved, { by, action: 'moved', before: String(from) });
    }
    return steps;
  });
}

export function deletePlanItem(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  by: string = userAuthor,
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const { listId, position } = placeOfItem(db, cardId, itemId);
    const row = db
      .prepare(`UPDATE plan_item SET deleted_at = ${nowSql} WHERE id = ? RETURNING *`)
      .get(itemId);
    shiftShownItems(db, listId, -1, position + 1, Number.MAX_SAFE_INTEGER);
    const step = toPlanItem(
      db,
      column.requireRow(row, () => new PlanItemNotFound(cardId, itemId, 'id')),
    );
    return recorded(db, step, { by, action: 'deleted' });
  });
}

export function restorePlanItem(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  by: string = userAuthor,
): PlanItem {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = column.requireRow(
      db.prepare('SELECT * FROM plan_item WHERE card_id = ? AND id = ?').get(cardId, itemId),
      () => new PlanItemNotFound(cardId, itemId, 'id'),
    );
    if (column.nullableText(row, 'deleted_at') === null) return toPlanItem(db, row);
    const listId = column.integer(row, 'list_id');
    const shownCount = stepsOfList(db, cardId, listId).length;
    const position = Math.min(column.integer(row, 'position'), shownCount + 1);
    shiftShownItems(db, listId, 1, position, Number.MAX_SAFE_INTEGER);
    const restored = db
      .prepare('UPDATE plan_item SET deleted_at = NULL, position = ? WHERE id = ? RETURNING *')
      .get(position, itemId);
    const step = toPlanItem(
      db,
      column.requireRow(restored, () => new PlanItemNotFound(cardId, itemId, 'id')),
    );
    return recorded(db, step, { by, action: 'restored' });
  });
}

export function moveStepToList(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  listId: number,
  by: string = userAuthor,
): PlanItem {
  return inTransaction(db, () => {
    getPlanList(db, cardId, listId);
    const from = placeOfItem(db, cardId, itemId);
    if (from.listId === listId) return toPlanItem(db, itemRow(db, cardId, itemId));
    touchCard(db, cardId);
    db.prepare(
      `UPDATE plan_item SET list_id = ?1,
         position = (SELECT coalesce(max(position), 0) + 1 FROM plan_item WHERE list_id = ?1 AND deleted_at IS NULL),
         awaiting_send = (SELECT card.auto_send = 1 AND card.working_list_id = ?1 AND plan_item.done = 0
             AND plan_item.started_at IS NULL AND plan_item.sent_at IS NULL
           FROM card WHERE card.id = plan_item.card_id)
       WHERE id = ?2`,
    ).run(listId, itemId);
    shiftShownItems(db, from.listId, -1, from.position + 1, Number.MAX_SAFE_INTEGER);
    return recorded(db, toPlanItem(db, itemRow(db, cardId, itemId)), {
      by,
      action: 'moved',
      before: `${String(from.position)} of list ${getPlanList(db, cardId, from.listId).name}`,
    });
  });
}

function itemRow(db: DatabaseSync, cardId: number, itemId: number): column.Row {
  return column.requireRow(
    db.prepare('SELECT * FROM plan_item WHERE card_id = ? AND id = ?').get(cardId, itemId),
    () => new PlanItemNotFound(cardId, itemId, 'id'),
  );
}

function shiftShownItems(
  db: DatabaseSync,
  listId: number,
  shift: number,
  low: number,
  high: number,
): void {
  db.prepare(
    'UPDATE plan_item SET position = -(position + ?) WHERE list_id = ? AND position BETWEEN ? AND ? AND deleted_at IS NULL',
  ).run(shift, listId, low, high);
  db.prepare(
    'UPDATE plan_item SET position = -position WHERE list_id = ? AND position < 0 AND deleted_at IS NULL',
  ).run(listId);
}

function toPlanItem(db: DatabaseSync, row: column.Row): PlanItem {
  const id = column.integer(row, 'id');
  return {
    id,
    cardId: column.integer(row, 'card_id'),
    listId: column.integer(row, 'list_id'),
    position: column.integer(row, 'position'),
    text: column.text(row, 'text'),
    done: column.integer(row, 'done') === 1,
    doneAt: column.nullableText(row, 'done_at'),
    doneBy: column.nullableText(row, 'done_by'),
    startedAt: column.nullableText(row, 'started_at'),
    pausedAt: column.nullableText(row, 'paused_at'),
    sentAt: column.nullableText(row, 'sent_at'),
    takenAt: column.nullableText(row, 'taken_at'),
    doneUnseen: column.integer(row, 'done_unseen') === 1,
    awaitingSend: column.integer(row, 'awaiting_send') === 1,
    addedBy: column.text(row, 'added_by'),
    editedAt: column.nullableText(row, 'edited_at'),
    editedBy: column.nullableText(row, 'edited_by'),
    substeps: substepsOf(db, id),
    attachments: attachmentsOf(db, { kind: 'plan-item', id }),
  };
}
