import type { Note } from '@tracker/core/types';
import { useRef, useState } from 'react';
import { authorName } from '../authors.ts';
import { dateTime } from '../time.ts';
import { useRevealedRow } from '../workbench/use-revealed-row.ts';
import { useCoarsePointer } from '../workbench/use-screen.ts';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';

export interface NotesFeedProps {
  readonly notes: readonly Note[];
  readonly onAdd: (body: string) => Promise<void>;
  readonly onDelete: (noteId: number, returnFocus: () => void) => void;
}

export function NotesFeed({ notes, onAdd, onDelete }: NotesFeedProps) {
  const [body, setBody] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const touch = useCoarsePointer();
  const { revealedId, reveal } = useRevealedRow('data-note-id');
  const focusAfterDeleting = (nextId: number | undefined) => () => {
    const nextDelete =
      nextId === undefined
        ? null
        : list.current?.querySelector<HTMLElement>(
            `[data-note-id="${String(nextId)}"] .delete-button`,
          );
    (nextDelete ?? noteField.current)?.focus();
  };
  const addNote = () => {
    const trimmed = body.trim();
    if (trimmed === '') return;
    onAdd(trimmed).then(
      () => {
        setBody('');
      },
      () => undefined,
    );
  };
  return (
    <div>
      <form
        className="compose"
        onSubmit={(event) => {
          event.preventDefault();
          addNote();
        }}
      >
        <AutoGrowTextArea
          ref={noteField}
          aria-label="New note"
          placeholder="Write a note"
          className={`compose-field${body.trim() === '' ? '' : ' compose-field-with-button'}`}
          value={body}
          onEnter={addNote}
          onChange={(event) => {
            setBody(event.target.value);
          }}
        />
        {body.trim() !== '' && (
          <button type="submit" className="compose-button">
            Add note
          </button>
        )}
      </form>
      {notes.length === 0 ? (
        <p className="muted">No notes yet.</p>
      ) : (
        <ul ref={list} className="notes">
          {notes.map((note, index) => (
            <li
              key={note.id}
              data-note-id={note.id}
              className="note"
              onClickCapture={() => {
                if (touch) reveal(note.id);
              }}
            >
              <div className="note-header">
                <span className="note-meta">{`${authorName(note.author)} · ${dateTime(note.createdAt)}`}</span>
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
              {note.body}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
