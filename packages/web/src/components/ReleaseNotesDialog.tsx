import { useId, useState } from 'react';
import type { ReleaseAnnouncement } from '../workbench/release-announcement.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { SheetGrip } from './SheetGrip.tsx';

function ReleaseNoteList({
  title,
  lines,
}: {
  readonly title: string;
  readonly lines: readonly string[];
}) {
  if (lines.length === 0) return null;
  return (
    <section className="release-notes-part">
      <h3>{title}</h3>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

function titleOf(announcement: ReleaseAnnouncement): string {
  return announcement.kind === 'available'
    ? `Tabline ${announcement.version} is out`
    : `What's new in Tabline ${announcement.version}`;
}

export function ReleaseNotesDialog({
  announcement,
  onClose,
}: {
  readonly announcement: ReleaseAnnouncement;
  readonly onClose: () => void;
}) {
  const titleId = useId();
  const { dialogProps } = useModalPicker(onClose);
  const [copied, setCopied] = useState(false);
  const { notes } = announcement;
  const withoutNotes = notes.added.length === 0 && notes.fixed.length === 0;
  return (
    <dialog
      {...dialogProps}
      className="picker device-dialog release-notes-dialog"
      aria-labelledby={titleId}
    >
      <SheetGrip onClose={onClose} />
      <div className="picker-body">
        <h2 id={titleId} className="device-dialog-title">
          {titleOf(announcement)}
        </h2>
        <div className="device-dialog-form">
          <ReleaseNoteList title="Added" lines={notes.added} />
          <ReleaseNoteList title="Fixed" lines={notes.fixed} />
          {withoutNotes && <p className="release-notes-empty">This release came without notes.</p>}
          {announcement.kind === 'available' && (
            <p className="release-notes-how">
              Run <code>{announcement.updateCommand}</code> in a terminal, then restart tabline
              board.
            </p>
          )}
          <div className="device-dialog-actions">
            {announcement.kind === 'available' && (
              <button
                type="button"
                aria-label={`Copy ${announcement.updateCommand}`}
                onClick={() => {
                  void navigator.clipboard.writeText(announcement.updateCommand).then(
                    () => {
                      setCopied(true);
                    },
                    () => undefined,
                  );
                }}
              >
                {copied ? 'Copied' : 'Copy the command'}
              </button>
            )}
            <button type="button" onClick={onClose}>
              {announcement.kind === 'available' ? 'Later' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
