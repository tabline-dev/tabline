import type { DatabaseSync } from 'node:sqlite';
import { attachmentsOf, attachPendingFiles } from './attachments.ts';
import { listNameAmongSeveral, type NewCardEvent, recordCardEvent } from './card-history.ts';
import { touchCard } from './cards.ts';
import * as column from './columns.ts';
import { PlanItemNotFound, SubstepNotFound } from './errors.ts';
import { workingListIdOf } from './plan-lists.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import { type Substep, substepNumber, userAuthor } from './types.ts';

function recorded(
  db: DatabaseSync,
  cardId: number,
  substep: Substep,
  event: Pick<NewCardEvent, 'by' | 'action' | 'before'>,
): Substep {
  const step = requireShownStep(db, cardId, substep.stepId);
  recordCardEvent(db, cardId, {
    ...event,
    subject: 'substep',
    text: substep.text,
    place: substepNumber(step, substep),
    list: listNameAmongSeveral(db, step.listId),
  });
  return substep;
}

export function recordSubstepSent(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  by: string,
): void {
  recorded(db, cardId, shownSubstep(db, cardId, substepId), { by, action: 'sent' });
}

export function substepsOf(db: DatabaseSync, stepId: number): Substep[] {
  return db
    .prepare(
      'SELECT * FROM substep WHERE plan_item_id = ? AND deleted_at IS NULL ORDER BY position',
    )
    .all(stepId)
    .map((row) => toSubstep(db, row));
}

export function substepAt(
  db: DatabaseSync,
  cardId: number,
  stepPosition: number,
  position: number,
  listId: number = workingListIdOf(db, cardId),
): Substep {
  const row = db
    .prepare(
      `SELECT substep.* FROM substep JOIN plan_item ON plan_item.id = substep.plan_item_id
       WHERE plan_item.card_id = ? AND plan_item.list_id = ? AND plan_item.position = ?
         AND plan_item.deleted_at IS NULL AND substep.position = ? AND substep.deleted_at IS NULL`,
    )
    .get(cardId, listId, stepPosition, position);
  return toSubstep(
    db,
    column.requireRow(
      row,
      () => new SubstepNotFound(cardId, `${String(stepPosition)}.${String(position)}`),
    ),
  );
}

export function substepOfRequest(
  db: DatabaseSync,
  stepId: number,
  requestId: string,
): Substep | null {
  const row = db
    .prepare('SELECT * FROM substep WHERE plan_item_id = ? AND request_id = ?')
    .get(stepId, requestId);
  return row === undefined ? null : toSubstep(db, row);
}

export function addSubstep(
  db: DatabaseSync,
  cardId: number,
  stepId: number,
  text: string,
  by: string,
  requestId: string | null = null,
  attachmentIds: readonly number[] = [],
): Substep {
  return inTransaction(db, () => {
    requireShownStep(db, cardId, stepId);
    const repeated = requestId === null ? null : substepOfRequest(db, stepId, requestId);
    if (repeated !== null) return repeated;
    touchCard(db, cardId);
    const added = db
      .prepare(
        `INSERT INTO substep (plan_item_id, position, text, added_by, request_id)
         VALUES (?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(stepId, substepsOf(db, stepId).length + 1, text, by, requestId);
    const { id } = toSubstep(
      db,
      column.requireRow(added, () => new TypeError('Sub-step insert returned no row')),
    );
    attachPendingFiles(db, cardId, { kind: 'substep', id }, attachmentIds);
    return recorded(db, cardId, shownSubstep(db, cardId, id), { by, action: 'added' });
  });
}

export function setSubstepDone(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  done: boolean,
  by: string,
): Substep {
  return inTransaction(db, () => {
    const substep = shownSubstep(db, cardId, substepId);
    if (substep.done === done) return substep;
    touchCard(db, cardId);
    db.prepare(
      `UPDATE substep SET done_at = ${done ? nowSql : 'NULL'}, done_by = ? WHERE id = ?`,
    ).run(done ? by : null, substepId);
    return recorded(db, cardId, shownSubstep(db, cardId, substepId), {
      by,
      action: done ? 'checked' : 'unchecked',
    });
  });
}

export function editSubstep(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  text: string,
  by: string,
): Substep {
  return inTransaction(db, () => {
    const before = shownSubstep(db, cardId, substepId).text;
    touchCard(db, cardId);
    db.prepare(
      `UPDATE substep SET text = ?, edited_at = ${nowSql}, edited_by = ? WHERE id = ?`,
    ).run(text, by, substepId);
    const edited = shownSubstep(db, cardId, substepId);
    if (before === text) return edited;
    return recorded(db, cardId, edited, { by, action: 'edited', before });
  });
}

export function attachToSubstep(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  attachmentIds: readonly number[],
): void {
  inTransaction(db, () => {
    shownSubstep(db, cardId, substepId);
    touchCard(db, cardId);
    attachPendingFiles(db, cardId, { kind: 'substep', id: substepId }, attachmentIds);
  });
}

export function attachToStep(
  db: DatabaseSync,
  cardId: number,
  stepId: number,
  attachmentIds: readonly number[],
): void {
  inTransaction(db, () => {
    requireShownStep(db, cardId, stepId);
    touchCard(db, cardId);
    attachPendingFiles(db, cardId, { kind: 'plan-item', id: stepId }, attachmentIds);
  });
}

export function moveSubstep(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  to: number,
  by: string = userAuthor,
): Substep {
  return inTransaction(db, () => {
    const { stepId, position: from } = shownSubstep(db, cardId, substepId);
    const others = substepsOf(db, stepId).filter((substep) => substep.id !== substepId);
    if (to < 1 || to > others.length + 1) {
      const step = requireShownStep(db, cardId, stepId);
      throw new SubstepNotFound(cardId, `${String(step.position)}.${String(to)}`);
    }
    touchCard(db, cardId);
    renumber(db, others.map((substep) => substep.id).toSpliced(to - 1, 0, substepId));
    const moved = shownSubstep(db, cardId, substepId);
    if (from === to) return moved;
    const before = substepNumber(requireShownStep(db, cardId, stepId), { position: from });
    return recorded(db, cardId, moved, { by, action: 'moved', before });
  });
}

export function substepPositionBeside(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  anchorId: number,
  side: 'before' | 'after',
): number {
  const moved = shownSubstep(db, cardId, substepId);
  const anchor = shownSubstep(db, cardId, anchorId);
  if (moved.stepId !== anchor.stepId) {
    throw new SubstepNotFound(cardId, `with id ${String(anchorId)} under the same step`);
  }
  if (moved.id === anchor.id) return anchor.position;
  const wanted = side === 'before' ? anchor.position : anchor.position + 1;
  return moved.position < wanted ? wanted - 1 : wanted;
}

export function deleteSubstep(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  by: string = userAuthor,
): Substep {
  return inTransaction(db, () => {
    const substep = shownSubstep(db, cardId, substepId);
    touchCard(db, cardId);
    db.prepare(`UPDATE substep SET deleted_at = ${nowSql} WHERE id = ?`).run(substepId);
    renumber(
      db,
      substepsOf(db, substep.stepId).map((left) => left.id),
    );
    return recorded(db, cardId, substep, { by, action: 'deleted' });
  });
}

export function restoreSubstep(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  by: string = userAuthor,
): Substep {
  return inTransaction(db, () => {
    const row = substepRow(db, cardId, substepId);
    if (column.nullableText(row, 'deleted_at') === null) return toSubstep(db, row);
    const { stepId, position } = toSubstep(db, row);
    touchCard(db, cardId);
    const shownIds = substepsOf(db, stepId).map((substep) => substep.id);
    db.prepare('UPDATE substep SET deleted_at = NULL WHERE id = ?').run(substepId);
    renumber(db, shownIds.toSpliced(position - 1, 0, substepId));
    return recorded(db, cardId, shownSubstep(db, cardId, substepId), { by, action: 'restored' });
  });
}

interface StepPlace {
  readonly listId: number;
  readonly position: number;
}

function requireShownStep(db: DatabaseSync, cardId: number, stepId: number): StepPlace {
  const row = db
    .prepare(
      'SELECT list_id, position FROM plan_item WHERE card_id = ? AND id = ? AND deleted_at IS NULL',
    )
    .get(cardId, stepId);
  const step = column.requireRow(row, () => new PlanItemNotFound(cardId, stepId, 'id'));
  return { listId: column.integer(step, 'list_id'), position: column.integer(step, 'position') };
}

function substepRow(db: DatabaseSync, cardId: number, substepId: number): column.Row {
  const row = db
    .prepare(
      `SELECT substep.* FROM substep JOIN plan_item ON plan_item.id = substep.plan_item_id
       WHERE plan_item.card_id = ? AND plan_item.deleted_at IS NULL AND substep.id = ?`,
    )
    .get(cardId, substepId);
  return column.requireRow(row, () => new SubstepNotFound(cardId, `with id ${String(substepId)}`));
}

function shownSubstep(db: DatabaseSync, cardId: number, substepId: number): Substep {
  const row = substepRow(db, cardId, substepId);
  if (column.nullableText(row, 'deleted_at') !== null) {
    throw new SubstepNotFound(cardId, `with id ${String(substepId)}`);
  }
  return toSubstep(db, row);
}

function renumber(db: DatabaseSync, substepIds: readonly number[]): void {
  const place = db.prepare('UPDATE substep SET position = ? WHERE id = ?');
  substepIds.forEach((substepId, index) => {
    place.run(index + 1, substepId);
  });
}

function toSubstep(db: DatabaseSync, row: column.Row): Substep {
  const id = column.integer(row, 'id');
  const doneAt = column.nullableText(row, 'done_at');
  return {
    id,
    stepId: column.integer(row, 'plan_item_id'),
    position: column.integer(row, 'position'),
    text: column.text(row, 'text'),
    done: doneAt !== null,
    doneAt,
    doneBy: column.nullableText(row, 'done_by'),
    addedBy: column.text(row, 'added_by'),
    editedAt: column.nullableText(row, 'edited_at'),
    editedBy: column.nullableText(row, 'edited_by'),
    attachments: attachmentsOf(db, { kind: 'substep', id }),
  };
}
