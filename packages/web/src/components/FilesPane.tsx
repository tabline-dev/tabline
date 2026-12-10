import { type CardFileEntry, fileSizeText } from '@tracker/core/types';
import { useState } from 'react';
import { downloadSessionFile, listCardFiles } from '../api/client.ts';
import { useLive } from '../api/use-live.ts';
import { dateTime, timeSince } from '../time.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { FileIcon } from './Attachments.tsx';
import { LiveStatus } from './LiveStatus.tsx';

export const noFilesYet = 'Files the session writes appear here.';

export function FilesPane({
  cardId,
  labelsSessions,
}: {
  readonly cardId: number;
  readonly labelsSessions: boolean;
}) {
  const files = useLive(`files:card:${String(cardId)}`, () => listCardFiles(cardId));
  const now = useMinuteClock();
  return (
    <div className="files-pane">
      {files.status !== 'ready' ? (
        <LiveStatus live={files} />
      ) : files.value.length === 0 ? (
        <p className="muted">{noFilesYet}</p>
      ) : (
        <ul className="session-files">
          {files.value.map((file) => (
            <li key={file.id} className="session-file">
              <SessionFileRow file={file} now={now} labelsSession={labelsSessions} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function sessionNameOf(file: CardFileEntry): string {
  return file.sessionTitle ?? `Session ${file.sessionId.slice(0, 8)}`;
}

function SessionFileRow({
  file,
  now,
  labelsSession,
}: {
  readonly file: CardFileEntry;
  readonly now: number;
  readonly labelsSession: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const details = (
    <>
      <span className="session-file-icon">
        <FileIcon />
      </span>
      <span className="session-file-text">
        <span className="session-file-line">
          <span className="session-file-name">{file.name}</span>
          {file.dir !== '' && <span className="session-file-dir">{file.dir}</span>}
        </span>
        <span className="session-file-line session-file-meta">
          <span>{file.size === null ? 'Deleted' : fileSizeText(file.size)}</span>
          <span title={dateTime(file.lastChangedAt)}>{timeSince(file.lastChangedAt, now)}</span>
          {labelsSession && <span className="session-file-session">{sessionNameOf(file)}</span>}
          {failed && <span className="session-file-failed">The download failed</span>}
        </span>
        {file.offered && (
          <span className="session-file-offer">{`Shared as ${file.title ?? file.name}`}</span>
        )}
      </span>
    </>
  );
  if (!file.exists) return <div className="session-file-row session-file-gone">{details}</div>;
  return (
    <button
      type="button"
      className="session-file-row"
      aria-label={`Download ${file.name}`}
      title={`Download ${file.name}`}
      onClick={() => {
        setFailed(false);
        downloadSessionFile(file.id).catch(() => {
          setFailed(true);
        });
      }}
    >
      {details}
    </button>
  );
}
