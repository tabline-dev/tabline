import type { DatabaseSync } from 'node:sqlite';

function isInTransaction(db: DatabaseSync): boolean {
  return db.isTransaction;
}

export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  if (isInTransaction(db)) return work();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (isInTransaction(db)) db.exec('ROLLBACK');
    throw error;
  }
}
