import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import {
  AttachmentNotFound,
  AttachmentNotPending,
  type AttachmentRefusal,
  TooManyAttachments,
} from './errors.ts';
import { type Attachment, attachmentsPerEntryLimit, fileSizeText } from './types.ts';

export interface PendingAttachmentInput {
  readonly cardId: number;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly storedName: string;
  readonly createdBy: string;
}

export type AttachmentOwner =
  | { readonly kind: 'note'; readonly id: number }
  | { readonly kind: 'plan-item'; readonly id: number }
  | { readonly kind: 'substep'; readonly id: number };

export function attachmentLine(attachment: Attachment): string {
  return `attachment: ${attachment.path} (${attachment.mime}, ${fileSizeText(attachment.size)})`;
}

const ownerColumns = {
  note: 'note_id',
  'plan-item': 'plan_item_id',
  substep: 'substep_id',
} as const;

const isPending = 'note_id IS NULL AND plan_item_id IS NULL AND substep_id IS NULL';

export function recordPendingAttachment(
  db: DatabaseSync,
  input: PendingAttachmentInput,
): Attachment {
  const row = db
    .prepare(
      `INSERT INTO attachment (card_id, name, mime, size, stored_name, created_by)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(input.cardId, input.name, input.mime, input.size, input.storedName, input.createdBy);
  return toAttachment(
    db,
    column.requireRow(row, () => new TypeError('Attachment insert returned no row')),
  );
}

export function getAttachment(db: DatabaseSync, attachmentId: number): Attachment {
  const row = db.prepare('SELECT * FROM attachment WHERE id = ?').get(attachmentId);
  return toAttachment(
    db,
    column.requireRow(row, () => new AttachmentNotFound(attachmentId)),
  );
}

export function attachmentsOf(db: DatabaseSync, owner: AttachmentOwner): Attachment[] {
  return db
    .prepare(`SELECT * FROM attachment WHERE ${ownerColumns[owner.kind]} = ? ORDER BY id`)
    .all(owner.id)
    .map((row) => toAttachment(db, row));
}

export function attachPendingFiles(
  db: DatabaseSync,
  cardId: number,
  owner: AttachmentOwner,
  attachmentIds: readonly number[],
): void {
  if (attachmentIds.length === 0) return;
  const heldCount = attachmentsOf(db, owner).length;
  if (heldCount + new Set(attachmentIds).size > attachmentsPerEntryLimit) {
    throw new TooManyAttachments(attachmentsPerEntryLimit);
  }
  const attach = db.prepare(
    `UPDATE attachment SET ${ownerColumns[owner.kind]} = ?
     WHERE id = ? AND card_id = ? AND ${isPending} RETURNING id`,
  );
  for (const attachmentId of new Set(attachmentIds)) {
    if (attach.get(owner.id, attachmentId, cardId) === undefined) {
      throw notPending(db, cardId, attachmentId);
    }
  }
}

function refusalOf(db: DatabaseSync, cardId: number, attachmentId: number): AttachmentRefusal {
  const row = db.prepare('SELECT card_id FROM attachment WHERE id = ?').get(attachmentId);
  if (row === undefined) return 'unknown';
  return column.integer(row, 'card_id') === cardId ? 'attached' : 'other-card';
}

function notPending(db: DatabaseSync, cardId: number, attachmentId: number): AttachmentNotPending {
  return new AttachmentNotPending(cardId, attachmentId, refusalOf(db, cardId, attachmentId));
}

const pendingLifetime = '-24 hours';

export function removeStalePendingAttachments(db: DatabaseSync): string[] {
  return db
    .prepare(
      `DELETE FROM attachment
       WHERE ${isPending}
         AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
       RETURNING stored_name`,
    )
    .all(pendingLifetime)
    .map((row) => column.text(row, 'stored_name'));
}

export function recordedAttachmentNames(db: DatabaseSync): string[] {
  return db
    .prepare('SELECT stored_name FROM attachment')
    .all()
    .map((row) => column.text(row, 'stored_name'));
}

export function pendingAttachmentsOf(
  db: DatabaseSync,
  cardId: number,
  attachmentIds: readonly number[],
): Attachment[] {
  const pending = db.prepare(
    `SELECT * FROM attachment WHERE id = ? AND card_id = ? AND ${isPending}`,
  );
  return attachmentIds.map((attachmentId) =>
    toAttachment(
      db,
      column.requireRow(pending.get(attachmentId, cardId), () =>
        notPending(db, cardId, attachmentId),
      ),
    ),
  );
}

export function attachmentsFolderOf(db: DatabaseSync): string {
  const location = db.location();
  if (location === null) throw new TypeError('Attachments need a database stored in a file');
  return join(dirname(location), 'attachments');
}

function toAttachment(db: DatabaseSync, row: column.Row): Attachment {
  const storedName = column.text(row, 'stored_name');
  return {
    id: column.integer(row, 'id'),
    cardId: column.integer(row, 'card_id'),
    noteId: column.nullableInteger(row, 'note_id'),
    planItemId: column.nullableInteger(row, 'plan_item_id'),
    substepId: column.nullableInteger(row, 'substep_id'),
    name: column.text(row, 'name'),
    mime: column.text(row, 'mime'),
    size: column.integer(row, 'size'),
    storedName,
    path: join(attachmentsFolderOf(db), storedName),
    createdAt: column.text(row, 'created_at'),
    createdBy: column.text(row, 'created_by'),
  };
}
