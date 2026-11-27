import type { Note } from '@tracker/core/types';
import { useState } from 'react';
import { authorName } from '../authors.ts';
import { dateTime } from '../time.ts';

export interface NotesFeedProps {
  readonly notes: readonly Note[];
  readonly onAdd: (body: string) => Promise<void>;
}

export function NotesFeed({ notes, onAdd }: NotesFeedProps) {
  const [body, setBody] = useState('');
  return (
    <div>
      {notes.length === 0 ? (
        <p className="muted">No notes yet.</p>
      ) : (
        <ul className="notes">
          {notes.map((note) => (
            <li key={note.id} className="note">
              <div className="note-meta">{`${authorName(note.author)} · ${dateTime(note.createdAt)}`}</div>
              {note.body}
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = body.trim();
          if (trimmed === '') return;
          onAdd(trimmed).then(
            () => {
              setBody('');
            },
            () => undefined,
          );
        }}
      >
        <textarea
          aria-label="New note"
          placeholder="Write a note"
          rows={2}
          className="editable-field"
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
          }}
        />
        <button type="submit">Add note</button>
      </form>
    </div>
  );
}
