import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { AttachmentNotFound, AttachmentNotPending, TooManyAttachments } from './errors.ts';
import { type Attachment, attachmentsPerEntryLimit, fileSizeText } from './types.ts';

export interface PendingAttachmentInput {
  readonly cardId: number;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly storedPath: string;
  readonly createdBy: string;
}

export type AttachmentOwner =
  | { readonly kind: 'note'; readonly id: number }
  | { readonly kind: 'plan-item'; readonly id: number };

export function attachmentLine(attachment: Attachment): string {
  return `attachment: ${attachment.storedPath} (${attachment.mime}, ${fileSizeText(attachment.size)})`;
}

const ownerColumns = { note: 'note_id', 'plan-item': 'plan_item_id' } as const;

export function recordPendingAttachment(
  db: DatabaseSync,
  input: PendingAttachmentInput,
): Attachment {
  const row = db
    .prepare(
      `INSERT INTO attachment (card_id, name, mime, size, stored_path, created_by)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(input.cardId, input.name, input.mime, input.size, input.storedPath, input.createdBy);
  return toAttachment(
    column.requireRow(row, () => new TypeError('Attachment insert returned no row')),
  );
}

export function getAttachment(db: DatabaseSync, attachmentId: number): Attachment {
  const row = db.prepare('SELECT * FROM attachment WHERE id = ?').get(attachmentId);
  return toAttachment(column.requireRow(row, () => new AttachmentNotFound(attachmentId)));
}

export function attachmentsOf(db: DatabaseSync, owner: AttachmentOwner): Attachment[] {
  return db
    .prepare(`SELECT * FROM attachment WHERE ${ownerColumns[owner.kind]} = ? ORDER BY id`)
    .all(owner.id)
    .map(toAttachment);
}

export function attachPendingFiles(
  db: DatabaseSync,
  cardId: number,
  owner: AttachmentOwner,
  attachmentIds: readonly number[],
): void {
  if (new Set(attachmentIds).size > attachmentsPerEntryLimit) {
    throw new TooManyAttachments(attachmentsPerEntryLimit);
  }
  const attach = db.prepare(
    `UPDATE attachment SET ${ownerColumns[owner.kind]} = ?
     WHERE id = ? AND card_id = ? AND note_id IS NULL AND plan_item_id IS NULL RETURNING id`,
  );
  for (const attachmentId of new Set(attachmentIds)) {
    if (attach.get(owner.id, attachmentId, cardId) === undefined) {
      throw new AttachmentNotPending(cardId, attachmentId);
    }
  }
}

const pendingLifetime = '-24 hours';

export function removeStalePendingAttachments(db: DatabaseSync): string[] {
  return db
    .prepare(
      `DELETE FROM attachment
       WHERE note_id IS NULL AND plan_item_id IS NULL
         AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
       RETURNING stored_path`,
    )
    .all(pendingLifetime)
    .map((row) => column.text(row, 'stored_path'));
}

export function recordedAttachmentPaths(db: DatabaseSync): string[] {
  return db
    .prepare('SELECT stored_path FROM attachment')
    .all()
    .map((row) => column.text(row, 'stored_path'));
}

export function pendingAttachmentsOf(
  db: DatabaseSync,
  cardId: number,
  attachmentIds: readonly number[],
): Attachment[] {
  const pending = db.prepare(
    'SELECT * FROM attachment WHERE id = ? AND card_id = ? AND note_id IS NULL AND plan_item_id IS NULL',
  );
  return attachmentIds.map((attachmentId) =>
    toAttachment(
      column.requireRow(
        pending.get(attachmentId, cardId),
        () => new AttachmentNotPending(cardId, attachmentId),
      ),
    ),
  );
}

function toAttachment(row: column.Row): Attachment {
  return {
    id: column.integer(row, 'id'),
    cardId: column.integer(row, 'card_id'),
    noteId: column.nullableInteger(row, 'note_id'),
    planItemId: column.nullableInteger(row, 'plan_item_id'),
    name: column.text(row, 'name'),
    mime: column.text(row, 'mime'),
    size: column.integer(row, 'size'),
    storedPath: column.text(row, 'stored_path'),
    createdAt: column.text(row, 'created_at'),
    createdBy: column.text(row, 'created_by'),
  };
}
