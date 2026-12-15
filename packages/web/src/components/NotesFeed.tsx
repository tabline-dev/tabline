import { type Note, numberNotes } from '@tracker/core/types';
import { useRef } from 'react';
import type { UploadFile } from '../attachment-uploads.ts';
import { authorName, useAuthors } from '../authors.ts';
import { dateTime } from '../time.ts';
import type { ReferenceLinks } from '../workbench/references.ts';
import {
  type ReferenceHighlight,
  useReferenceHighlight,
} from '../workbench/use-reference-highlight.ts';
import { tapKeepsRowHidden, useRevealedRow } from '../workbench/use-revealed-row.ts';
import { useTouchLayout } from '../workbench/use-screen.ts';
import { AttachmentList } from './Attachments.tsx';
import { ComposeField } from './ComposeField.tsx';
import { NoteText } from './NoteText.tsx';
import { ReferenceFlash } from './ReferenceText.tsx';

export interface NotesFeedProps {
  readonly notes: readonly Note[];
  readonly onAdd: (
    body: string,
    attachmentIds: readonly number[],
    requestId: string,
  ) => Promise<void>;
  readonly onDelete: (noteId: number, returnFocus: () => void) => void;
  readonly onUpload?: UploadFile;
  readonly links?: ReferenceLinks;
  readonly highlight?: ReferenceHighlight | null;
}

export function NotesFeed({
  notes,
  onAdd,
  onDelete,
  onUpload,
  links,
  highlight = null,
}: NotesFeedProps) {
  const list = useRef<HTMLUListElement>(null);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const touch = useTouchLayout();
  const authors = useAuthors();
  const { revealedId, reveal } = useRevealedRow('data-note-id');
  const numbered = numberNotes(notes);
  const idOfNumber = (number: number) => numbered.find((entry) => entry.number === number)?.note.id;
  const flash = useReferenceHighlight(highlight, (number) => {
    const id = idOfNumber(number);
    return id === undefined ? null : list.current?.querySelector(`[data-note-id="${String(id)}"]`);
  });
  const focusAfterDeleting = (nextId: number | undefined) => () => {
    const nextDelete =
      nextId === undefined
        ? null
        : list.current?.querySelector<HTMLElement>(
            `[data-note-id="${String(nextId)}"] .delete-button`,
          );
    (nextDelete ?? noteField.current)?.focus();
  };
  return (
    <div>
      <ComposeField
        ref={noteField}
        label="New note"
        placeholder="Write a note"
        submitLabel="Add note"
        multiline
        cleanText={(text) => text.trim()}
        onAdd={onAdd}
        onUpload={onUpload}
      />
      {notes.length === 0 ? (
        <p className="muted">No notes yet.</p>
      ) : (
        <ul ref={list} className="notes">
          {numbered.map(({ note, number }, index) => (
            <li
              key={note.id}
              data-note-id={note.id}
              className={touch && revealedId === note.id ? 'note note-revealed' : 'note'}
              onClickCapture={(event) => {
                if (touch && !tapKeepsRowHidden(event.target)) reveal(note.id);
              }}
              onKeyUp={(event) => {
                if (touch && event.key === 'Tab') reveal(note.id);
              }}
            >
              <div className="note-header">
                <span>
                  <span className="note-meta">{`${authorName(note.author, authors)} · ${dateTime(note.createdAt)}`}</span>
                  <span className="note-number">{`#${String(number)}`}</span>
                </span>
                {(!touch || revealedId === note.id) && (
                  <button
                    type="button"
                    className="delete-button note-delete"
                    aria-label="Delete note"
                    onClick={() => {
                      onDelete(note.id, focusAfterDeleting(notes[index + 1]?.id));
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              <NoteText body={note.body} links={links} />
              <AttachmentList attachments={note.attachments} />
              {flash !== null && number === flash.number && <ReferenceFlash key={flash.key} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
