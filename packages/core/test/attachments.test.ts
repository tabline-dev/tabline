import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  getAttachment,
  recordPendingAttachment,
  removeStalePendingAttachments,
} from '../src/attachments.ts';
import { createCard } from '../src/cards.ts';
import { AttachmentNotFound, AttachmentNotPending, TooManyAttachments } from '../src/errors.ts';
import { addNote, deleteNote, listNotes, noteOfRequest } from '../src/notes.ts';
import { addPlanItem, deletePlanItem, listPlanItems, planItemOfRequest } from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import { fileSizeText } from '../src/types.ts';
import { openClosingDatabase, tempDatabase, tempDatabasePath } from './temp-database.ts';

function cardIn(db: DatabaseSync, title = 'Fix login'): number {
  return createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title,
    createdBy: 'user',
  }).id;
}

function upload(db: DatabaseSync, cardId: number, name = 'screenshot.png') {
  return recordPendingAttachment(db, {
    cardId,
    name,
    mime: 'image/png',
    size: 2048,
    storedName: `${String(cardId)}/ab12-${name}`,
    createdBy: 'user',
  });
}

describe('attachments', () => {
  it('records an upload as pending on its card, owned by no note or step', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const pending = upload(db, cardId);
    expect(getAttachment(db, pending.id)).toMatchObject({
      cardId,
      noteId: null,
      planItemId: null,
      substepId: null,
      name: 'screenshot.png',
      mime: 'image/png',
      size: 2048,
      createdBy: 'user',
    });
  });

  it('keeps the file name relative to the attachments folder and gives the path beside the database', () => {
    const path = tempDatabasePath();
    const db = openClosingDatabase(path);
    const cardId = cardIn(db);
    const pending = upload(db, cardId, 'shot.png');
    expect(pending.storedName).toBe(`${String(cardId)}/ab12-shot.png`);
    expect(pending.path).toBe(join(dirname(path), 'attachments', String(cardId), 'ab12-shot.png'));
    expect(db.prepare('SELECT stored_name FROM attachment').get()).toEqual({
      stored_name: `${String(cardId)}/ab12-shot.png`,
    });
  });

  it('shows uploads on the note written with them, in upload order', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const first = upload(db, cardId, 'one.png');
    const second = upload(db, cardId, 'two.pdf');
    const note = addNote(db, cardId, 'user', 'See these', [first.id, second.id]);
    expect(note.attachments.map((attachment) => attachment.name)).toEqual(['one.png', 'two.pdf']);
    expect(listNotes(db, cardId)[0]?.attachments.map((attachment) => attachment.noteId)).toEqual([
      note.id,
      note.id,
    ]);
  });

  it('shows uploads on the step added with them and none on other steps', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    addPlanItem(db, cardId, 'Plain step');
    const file = upload(db, cardId);
    const step = addPlanItem(db, cardId, 'Match the mockup', 'user', { attachmentIds: [file.id] });
    expect(step.attachments).toMatchObject([{ id: file.id, planItemId: step.id }]);
    expect(listPlanItems(db, cardId).map((item) => item.attachments.length)).toEqual([0, 1]);
  });

  it('refuses an upload of another card and writes no note', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const other = upload(db, cardIn(db, 'Other'));
    expect(() => addNote(db, cardId, 'user', 'Stolen', [other.id])).toThrow(AttachmentNotPending);
    expect(listNotes(db, cardId)).toEqual([]);
    expect(getAttachment(db, other.id).noteId).toBeNull();
  });

  it('refuses an upload already attached to a note', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const file = upload(db, cardId);
    addNote(db, cardId, 'user', 'First', [file.id]);
    expect(() => addPlanItem(db, cardId, 'Again', 'user', { attachmentIds: [file.id] })).toThrow(
      AttachmentNotPending,
    );
    expect(listPlanItems(db, cardId)).toEqual([]);
  });

  it('names the reason an attachment cannot be attached', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const attached = upload(db, cardId);
    addNote(db, cardId, 'user', 'First', [attached.id]);
    const elsewhere = upload(db, cardIn(db, 'Other'));
    expect(() => addNote(db, cardId, 'user', 'Again', [attached.id])).toThrow(
      `Attachment ${String(attached.id)} is already attached to another step or note`,
    );
    expect(() => addNote(db, cardId, 'user', 'Stolen', [elsewhere.id])).toThrow(
      `Attachment ${String(elsewhere.id)} was uploaded to another card, not card #${String(cardId)}`,
    );
    expect(() => addNote(db, cardId, 'user', 'Lost', [9999])).toThrow(
      'Attachment 9999 does not exist; upload the file again',
    );
  });

  it('finds the step and the note added under a request id, and nothing under another', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const file = upload(db, cardId);
    const step = addPlanItem(db, cardId, 'Match the mockup', 'user', {
      attachmentIds: [file.id],
      requestId: 'r-step',
    });
    const note = addNote(db, cardId, 'user', 'See this', [], 'r-note');
    expect(planItemOfRequest(db, cardId, 'r-step')?.id).toBe(step.id);
    expect(noteOfRequest(db, cardId, 'r-note')?.id).toBe(note.id);
    expect(planItemOfRequest(db, cardId, 'r-note')).toBeNull();
    expect(planItemOfRequest(db, cardIn(db, 'Other'), 'r-step')).toBeNull();
  });

  it('still finds a step added under a request id after it was deleted', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const step = addPlanItem(db, cardId, 'Short lived', 'user', { requestId: 'r-gone' });
    deletePlanItem(db, cardId, step.id);
    expect(planItemOfRequest(db, cardId, 'r-gone')?.id).toBe(step.id);
  });

  it('refuses more than ten files on one note', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const ids = Array.from(
      { length: 11 },
      (_, index) => upload(db, cardId, `${String(index)}.png`).id,
    );
    expect(() => addNote(db, cardId, 'user', 'Too many', ids)).toThrow(TooManyAttachments);
    expect(listNotes(db, cardId)).toEqual([]);
  });

  it('keeps the attachments of a deleted note', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const file = upload(db, cardId);
    const note = addNote(db, cardId, 'user', 'Gone soon', [file.id]);
    deleteNote(db, cardId, note.id);
    expect(getAttachment(db, file.id).noteId).toBe(note.id);
  });

  it('removes pending uploads older than a day and gives back their files', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const stale = upload(db, cardId, 'stale.png');
    const fresh = upload(db, cardId, 'fresh.png');
    const attachedLongAgo = upload(db, cardId, 'kept.png');
    addNote(db, cardId, 'user', 'Kept', [attachedLongAgo.id]);
    db.prepare(
      "UPDATE attachment SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-25 hours') WHERE id IN (?, ?)",
    ).run(stale.id, attachedLongAgo.id);
    expect(removeStalePendingAttachments(db)).toEqual([stale.storedName]);
    expect(() => getAttachment(db, stale.id)).toThrow(AttachmentNotFound);
    expect(getAttachment(db, fresh.id).id).toBe(fresh.id);
    expect(getAttachment(db, attachedLongAgo.id).id).toBe(attachedLongAgo.id);
  });

  it('never gives a new upload the id of a removed one', () => {
    const db = tempDatabase();
    const cardId = cardIn(db);
    const abandoned = upload(db, cardId, 'abandoned.png');
    db.prepare(
      "UPDATE attachment SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-25 hours') WHERE id = ?",
    ).run(abandoned.id);
    removeStalePendingAttachments(db);
    expect(upload(db, cardId, 'next.png').id).toBeGreaterThan(abandoned.id);
  });
});

describe('fileSizeText', () => {
  it('says bytes, kilobytes or megabytes', () => {
    expect(fileSizeText(900)).toBe('900 B');
    expect(fileSizeText(240 * 1024)).toBe('240 KB');
    expect(fileSizeText(Math.round(2.5 * 1024 * 1024))).toBe('2.5 MB');
  });
});
