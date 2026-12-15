import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import {
  type CardEvent,
  type CardEventSubject,
  cardEventActions,
  cardEventSubjects,
  deviceAuthorPrefix,
} from './types.ts';

export type NewCardEvent = Pick<CardEvent, 'by' | 'action' | 'subject' | 'text'> &
  Partial<Pick<CardEvent, 'place' | 'list' | 'before'>>;

export const cardEventPage = 100;

export function recordCardEvent(db: DatabaseSync, cardId: number, event: NewCardEvent): void {
  db.prepare(
    `INSERT INTO card_event (card_id, by, action, subject, text, place, list, before)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    cardId,
    event.by,
    event.action,
    event.subject,
    event.text,
    event.place ?? null,
    event.list ?? null,
    event.before ?? null,
  );
}

export function listNameAmongSeveral(db: DatabaseSync, listId: number): string | null {
  const row = db
    .prepare(
      `SELECT name FROM plan_list WHERE id = ?1
         AND (SELECT count(*) FROM plan_list AS other WHERE other.card_id = plan_list.card_id) > 1`,
    )
    .get(listId);
  return row === undefined ? null : column.text(row, 'name');
}

export interface CardHistoryFilter {
  readonly olderThan?: number;
  readonly withoutSubjects?: readonly CardEventSubject[];
}

export function cardHistory(
  db: DatabaseSync,
  cardId: number,
  { olderThan = Number.MAX_SAFE_INTEGER, withoutSubjects = [] }: CardHistoryFilter = {},
): CardEvent[] {
  const excluded = withoutSubjects.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT * FROM card_event WHERE card_id = ? AND id < ? AND subject NOT IN (${excluded})
       ORDER BY id DESC LIMIT ?`,
    )
    .all(cardId, olderThan, ...withoutSubjects, cardEventPage)
    .map(toCardEvent);
}

export function deviceNamesOnCard(
  db: DatabaseSync,
  cardId: number,
): Readonly<Record<string, string>> {
  const rows = db
    .prepare(
      `WITH author (name) AS (
         SELECT added_by FROM plan_item WHERE card_id = ?1
         UNION SELECT edited_by FROM plan_item WHERE card_id = ?1
         UNION SELECT done_by FROM plan_item WHERE card_id = ?1
         UNION SELECT substep.added_by FROM substep
           JOIN plan_item ON plan_item.id = substep.plan_item_id WHERE plan_item.card_id = ?1
         UNION SELECT substep.edited_by FROM substep
           JOIN plan_item ON plan_item.id = substep.plan_item_id WHERE plan_item.card_id = ?1
         UNION SELECT substep.done_by FROM substep
           JOIN plan_item ON plan_item.id = substep.plan_item_id WHERE plan_item.card_id = ?1
         UNION SELECT author FROM note WHERE card_id = ?1
         UNION SELECT by FROM card_event WHERE card_id = ?1)
       SELECT ?2 || device.id AS author, device.name FROM device
       WHERE ?2 || device.id IN (SELECT name FROM author) ORDER BY device.id`,
    )
    .all(cardId, deviceAuthorPrefix);
  return Object.fromEntries(
    rows.map((row) => [column.text(row, 'author'), column.text(row, 'name')]),
  );
}

function toCardEvent(row: column.Row): CardEvent {
  return {
    id: column.integer(row, 'id'),
    at: column.text(row, 'at'),
    by: column.text(row, 'by'),
    action: column.oneOf(row, 'action', cardEventActions),
    subject: column.oneOf(row, 'subject', cardEventSubjects),
    text: column.text(row, 'text'),
    place: column.nullableText(row, 'place'),
    list: column.nullableText(row, 'list'),
    before: column.nullableText(row, 'before'),
  };
}
