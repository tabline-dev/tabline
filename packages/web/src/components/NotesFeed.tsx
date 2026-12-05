import type { Note } from '@tracker/core/types';
import { useRef, useState } from 'react';
import { type UploadFile, usePendingUploads } from '../attachment-uploads.ts';
import { authorName } from '../authors.ts';
import { dateTime } from '../time.ts';
import { type ReferenceLinks, referenceSegments } from '../workbench/references.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import {
  type ReferenceHighlight,
  useReferenceHighlight,
} from '../workbench/use-reference-highlight.ts';
import { useRevealedRow } from '../workbench/use-revealed-row.ts';
import { useCoarsePointer } from '../workbench/use-screen.ts';
import {
  AttachButton,
  AttachmentList,
  attachableFieldProps,
  PendingUploadList,
} from './Attachments.tsx';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';
import {
  DictateButton,
  DictationNotice,
  dictatedField,
  stopDictationOnEscape,
} from './Dictation.tsx';
import { ReferenceFlash, ReferenceText } from './ReferenceText.tsx';

export interface NotesFeedProps {
  readonly notes: readonly Note[];
  readonly onAdd: (body: string, attachmentIds: readonly number[]) => Promise<void>;
  readonly onDelete: (noteId: number, returnFocus: () => void) => void;
  readonly onUpload?: UploadFile;
  readonly links?: ReferenceLinks;
  readonly highlight?: ReferenceHighlight | null;
}

export function noteNumbersOf(notes: readonly Note[]): ReadonlyMap<number, number> {
  return new Map(
    notes
      .map((note) => note.id)
      .toSorted((left, right) => left - right)
      .map((id, index) => [id, index + 1]),
  );
}

function NoteBody({
  body,
  links,
}: {
  readonly body: string;
  readonly links: ReferenceLinks | undefined;
}) {
  const segments = links === undefined ? [] : referenceSegments(body, links.exists);
  if (links === undefined || segments.every(({ reference }) => reference === null)) return body;
  return <ReferenceText segments={segments} onFollow={links.follow} />;
}

export function NotesFeed({
  notes,
  onAdd,
  onDelete,
  onUpload,
  links,
  highlight = null,
}: NotesFeedProps) {
  const [body, setBody] = useState('');
  const files = usePendingUploads(onUpload);
  const attachable = onUpload !== undefined;
  const dictation = useDictation(body, setBody);
  const dictated = dictatedField(dictation, body);
  const toolCount = Number(attachable) + Number(dictation.available);
  const offersAdd = dictated.value.trim() !== '' || files.uploads.length > 0;
  const list = useRef<HTMLUListElement>(null);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const touch = useCoarsePointer();
  const { revealedId, reveal } = useRevealedRow('data-note-id');
  const numbers = noteNumbersOf(notes);
  const idOfNumber = (number: number) =>
    [...numbers].find(([, numbered]) => numbered === number)?.[0];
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
  const addNote = () => {
    const trimmed = dictated.value.trim();
    if (!files.canSave(trimmed)) return;
    dictation.commitInterim();
    onAdd(trimmed, files.attachmentIds).then(
      () => {
        setBody('');
        files.clear();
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
        <div className="compose-input" data-tools={toolCount}>
          <AutoGrowTextArea
            ref={noteField}
            aria-label="New note"
            placeholder="Write a note"
            className={`compose-field${offersAdd ? ' compose-field-with-button' : ''}${dictated.className}`}
            value={dictated.value}
            onEnter={addNote}
            onChange={(event) => {
              dictation.interrupt();
              setBody(event.target.value);
            }}
            onKeyDown={stopDictationOnEscape(dictation)}
            {...(attachable ? attachableFieldProps(files.add) : {})}
          />
          {offersAdd && (
            <button
              type="submit"
              className="compose-button"
              disabled={!files.canSave(dictated.value)}
              title={files.blockedReason ?? undefined}
            >
              Add note
            </button>
          )}
          <span className="compose-tools">
            {dictation.available && <DictateButton dictation={dictation} />}
            {attachable && <AttachButton onFiles={files.add} />}
          </span>
        </div>
        {dictation.available && <DictationNotice dictation={dictation} />}
        <PendingUploadList uploads={files.uploads} notice={files.notice} onRemove={files.remove} />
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
                <span>
                  <span className="note-meta">{`${authorName(note.author)} · ${dateTime(note.createdAt)}`}</span>
                  <span className="note-number">{`#${String(numbers.get(note.id) ?? index + 1)}`}</span>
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
              <NoteBody body={note.body} links={links} />
              <AttachmentList attachments={note.attachments} />
              {flash !== null && numbers.get(note.id) === flash.number && (
                <ReferenceFlash key={flash.key} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
