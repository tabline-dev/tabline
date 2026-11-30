import { databasePath, openDatabase } from '@tracker/core';
import { onTestFinished } from 'vitest';
import { tempFolder } from './temp-folder.ts';

export function openTemporaryDatabase() {
  const db = openDatabase(databasePath(tempFolder('trk-reconcile-')));
  onTestFinished(() => {
    if (db.isOpen) db.close();
  });
  return db;
}
