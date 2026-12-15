import type { DatabaseSync } from 'node:sqlite';
import { recordCardEvent } from './card-history.ts';
import { touchCard } from './cards.ts';
import * as column from './columns.ts';
import {
  CardNotFound,
  LastPlanList,
  PlanListNameInvalid,
  PlanListNameTaken,
  PlanListNotEmpty,
  PlanListNotFound,
} from './errors.ts';
import { inTransaction } from './transaction.ts';
import { type PlanList, planListNameLimit, userAuthor } from './types.ts';

export type ListDeletion = 'only-if-empty' | 'with-steps';

export function workingListIdOf(db: DatabaseSync, cardId: number): number {
  const row = db.prepare('SELECT working_list_id FROM card WHERE id = ?').get(cardId);
  return column.integer(
    column.requireRow(row, () => new CardNotFound(cardId)),
    'working_list_id',
  );
}

export function listPlanLists(db: DatabaseSync, cardId: number): PlanList[] {
  const workingListId = workingListIdOf(db, cardId);
  return db
    .prepare('SELECT * FROM plan_list WHERE card_id = ? ORDER BY position')
    .all(cardId)
    .map((row) => toPlanList(row, workingListId));
}

export function getPlanList(db: DatabaseSync, cardId: number, listId: number): PlanList {
  const row = db
    .prepare('SELECT * FROM plan_list WHERE card_id = ? AND id = ?')
    .get(cardId, listId);
  return toPlanList(
    column.requireRow(row, () => new PlanListNotFound(cardId, { id: listId })),
    workingListIdOf(db, cardId),
  );
}

export function planListNamed(db: DatabaseSync, cardId: number, name: string): PlanList {
  const lists = listPlanLists(db, cardId);
  const wanted = name.trim().toLocaleLowerCase();
  const found = lists.find((list) => list.name.toLocaleLowerCase() === wanted);
  if (found === undefined) {
    throw new PlanListNotFound(cardId, { name, known: lists.map((list) => list.name) });
  }
  return found;
}

function checkedName(db: DatabaseSync, cardId: number, name: string, listId: number | null) {
  const trimmed = name.trim();
  if (trimmed === '' || trimmed.length > planListNameLimit) {
    throw new PlanListNameInvalid(planListNameLimit);
  }
  const taken = listPlanLists(db, cardId).some(
    (list) => list.id !== listId && list.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
  );
  if (taken) throw new PlanListNameTaken(cardId, trimmed);
  return trimmed;
}

export function addPlanList(
  db: DatabaseSync,
  cardId: number,
  name: string,
  by: string = userAuthor,
): PlanList {
  return inTransaction(db, () => {
    touchCard(db, cardId);
    const row = db
      .prepare(
        `INSERT INTO plan_list (card_id, name, position)
         VALUES (?1, ?2, (SELECT coalesce(max(position), 0) + 1 FROM plan_list WHERE card_id = ?1))
         RETURNING *`,
      )
      .get(cardId, checkedName(db, cardId, name, null));
    const list = toPlanList(
      column.requireRow(row, () => new TypeError('Plan list insert returned no row')),
      workingListIdOf(db, cardId),
    );
    recordCardEvent(db, cardId, { by, action: 'added', subject: 'list', text: list.name });
    return list;
  });
}

export function renamePlanList(
  db: DatabaseSync,
  cardId: number,
  listId: number,
  name: string,
  by: string = userAuthor,
): PlanList {
  return inTransaction(db, () => {
    const before = getPlanList(db, cardId, listId).name;
    touchCard(db, cardId);
    db.prepare('UPDATE plan_list SET name = ? WHERE id = ?').run(
      checkedName(db, cardId, name, listId),
      listId,
    );
    const renamed = getPlanList(db, cardId, listId);
    if (renamed.name !== before) {
      recordCardEvent(db, cardId, {
        by,
        action: 'edited',
        subject: 'list',
        text: renamed.name,
        before,
      });
    }
    return renamed;
  });
}

function renumberLists(db: DatabaseSync, listIds: readonly number[]): void {
  const place = db.prepare('UPDATE plan_list SET position = ? WHERE id = ?');
  listIds.forEach((listId, index) => {
    place.run(index + 1, listId);
  });
}

export function movePlanList(
  db: DatabaseSync,
  cardId: number,
  listId: number,
  to: number,
): PlanList[] {
  return inTransaction(db, () => {
    getPlanList(db, cardId, listId);
    const others = listPlanLists(db, cardId)
      .map((list) => list.id)
      .filter((id) => id !== listId);
    if (!Number.isInteger(to) || to < 1 || to > others.length + 1) {
      throw new PlanListNotFound(cardId, { position: to });
    }
    touchCard(db, cardId);
    renumberLists(db, others.toSpliced(to - 1, 0, listId));
    return listPlanLists(db, cardId);
  });
}

export function setWorkingList(db: DatabaseSync, cardId: number, listId: number): PlanList {
  return inTransaction(db, () => {
    getPlanList(db, cardId, listId);
    touchCard(db, cardId);
    db.prepare('UPDATE card SET working_list_id = ? WHERE id = ?').run(listId, cardId);
    db.prepare('UPDATE plan_item SET awaiting_send = 0 WHERE card_id = ? AND list_id != ?').run(
      cardId,
      listId,
    );
    return getPlanList(db, cardId, listId);
  });
}

export function deletePlanList(
  db: DatabaseSync,
  cardId: number,
  listId: number,
  deletion: ListDeletion,
  by: string = userAuthor,
): void {
  inTransaction(db, () => {
    const list = getPlanList(db, cardId, listId);
    const lists = listPlanLists(db, cardId);
    if (lists.length === 1) throw new LastPlanList(cardId);
    const shown = db
      .prepare('SELECT count(*) AS steps FROM plan_item WHERE list_id = ? AND deleted_at IS NULL')
      .get(listId);
    const stepCount = shown === undefined ? 0 : column.integer(shown, 'steps');
    if (stepCount > 0 && deletion === 'only-if-empty') {
      throw new PlanListNotEmpty(cardId, list.name, stepCount);
    }
    touchCard(db, cardId);
    recordCardEvent(db, cardId, {
      by,
      action: 'deleted',
      subject: 'list',
      text: list.name,
      ...(stepCount === 0 ? {} : { before: String(stepCount) }),
    });
    db.prepare('DELETE FROM plan_item WHERE list_id = ?').run(listId);
    db.prepare('DELETE FROM plan_list WHERE id = ?').run(listId);
    const left = lists.filter((other) => other.id !== listId);
    renumberLists(
      db,
      left.map((other) => other.id),
    );
    const [first] = left;
    if (list.working && first !== undefined) {
      db.prepare('UPDATE card SET working_list_id = ? WHERE id = ?').run(first.id, cardId);
    }
  });
}

function toPlanList(row: column.Row, workingListId: number): PlanList {
  const id = column.integer(row, 'id');
  return {
    id,
    cardId: column.integer(row, 'card_id'),
    name: column.text(row, 'name'),
    position: column.integer(row, 'position'),
    working: id === workingListId,
  };
}
