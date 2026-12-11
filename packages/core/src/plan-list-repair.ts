import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { inTransaction } from './transaction.ts';

function hasRowsWithoutList(db: DatabaseSync): boolean {
  return (
    db.prepare('SELECT 1 FROM card WHERE working_list_id IS NULL LIMIT 1').get() !== undefined ||
    db.prepare('SELECT 1 FROM plan_item WHERE list_id IS NULL LIMIT 1').get() !== undefined
  );
}

export function adoptStepsWithoutList(db: DatabaseSync): void {
  if (!hasRowsWithoutList(db)) return;
  inTransaction(db, () => {
    db.exec(`
      INSERT INTO plan_list (card_id, name, position)
        SELECT id, 'Main', 1 FROM card
        WHERE NOT EXISTS (SELECT 1 FROM plan_list WHERE plan_list.card_id = card.id);
      UPDATE card SET working_list_id = (
        SELECT id FROM plan_list WHERE plan_list.card_id = card.id ORDER BY position LIMIT 1)
      WHERE working_list_id IS NULL;
    `);
    const orphans = db
      .prepare(
        `SELECT plan_item.id, card.working_list_id, plan_item.deleted_at IS NOT NULL AS deleted
         FROM plan_item JOIN card ON card.id = plan_item.card_id
         WHERE plan_item.list_id IS NULL
         ORDER BY plan_item.card_id, plan_item.position, plan_item.id`,
      )
      .all();
    const adoptShown = db.prepare(
      `UPDATE plan_item SET list_id = ?1,
         position = (SELECT coalesce(max(position), 0) + 1 FROM plan_item WHERE list_id = ?1 AND deleted_at IS NULL)
       WHERE id = ?2`,
    );
    const adoptDeleted = db.prepare('UPDATE plan_item SET list_id = ? WHERE id = ?');
    for (const orphan of orphans) {
      const adopt = column.integer(orphan, 'deleted') === 1 ? adoptDeleted : adoptShown;
      adopt.run(column.integer(orphan, 'working_list_id'), column.integer(orphan, 'id'));
    }
  });
}
