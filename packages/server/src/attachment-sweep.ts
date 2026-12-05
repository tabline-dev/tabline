import { type Dirent, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  attachmentsFolderOf,
  recordedAttachmentNames,
  removeStalePendingAttachments,
} from '@tracker/core';

const storedNamePattern = /^[1-9][0-9]*\/[A-Za-z0-9._-]+$/;

function entriesOf(folder: string, logFailure: (error: unknown) => void): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) logFailure(error);
    return [];
  }
}

function removeFile(path: string, logFailure: (error: unknown) => void): void {
  try {
    rmSync(path, { force: true });
  } catch (error) {
    logFailure(error);
  }
}

export function sweepAttachments(db: DatabaseSync, logFailure: (error: unknown) => void): void {
  const root = attachmentsFolderOf(db);
  for (const storedName of removeStalePendingAttachments(db)) {
    if (storedNamePattern.test(storedName)) removeFile(join(root, storedName), logFailure);
  }
  const recorded = new Set(recordedAttachmentNames(db));
  for (const cardFolder of entriesOf(root, logFailure)) {
    if (!cardFolder.isDirectory()) continue;
    for (const entry of entriesOf(join(root, cardFolder.name), logFailure)) {
      if (!entry.isFile()) continue;
      const storedName = `${cardFolder.name}/${entry.name}`;
      if (!recorded.has(storedName))
        removeFile(join(root, cardFolder.name, entry.name), logFailure);
    }
  }
}
