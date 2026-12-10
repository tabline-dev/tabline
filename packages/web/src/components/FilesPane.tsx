import { fileSizeText, type SessionFileEntry } from '@tracker/core/types';
import { useState } from 'react';
import { downloadSessionFile, listSessionFiles } from '../api/client.ts';
import { useLive } from '../api/use-live.ts';
import { dateTime, timeSince } from '../time.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { FileIcon } from './Attachments.tsx';
import { LiveStatus } from './LiveStatus.tsx';

export const noFilesYet = 'Files the session writes appear here.';

export function FilesPane({ sessionId }: { readonly sessionId: string | null }) {
  return (
    <div className="files-pane">
      {sessionId === null ? (
        <p className="muted">{noFilesYet}</p>
      ) : (
        <SessionFiles key={sessionId} sessionId={sessionId} />
      )}
    </div>
  );
}

function SessionFiles({ sessionId }: { readonly sessionId: string }) {
  const files = useLive(`files:${sessionId}`, () => listSessionFiles(sessionId));
  const now = useMinuteClock();
  if (files.status !== 'ready') return <LiveStatus live={files} />;
  if (files.value.length === 0) return <p className="muted">{noFilesYet}</p>;
  return (
    <ul className="session-files">
      {files.value.map((file) => (
        <li key={file.id} className="session-file">
          <SessionFileRow file={file} now={now} />
        </li>
      ))}
    </ul>
  );
}

function SessionFileRow({ file, now }: { readonly file: SessionFileEntry; readonly now: number }) {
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
        downloadSessionFile(file.id, file.name).catch(() => {
          setFailed(true);
        });
      }}
    >
      {details}
    </button>
  );
}
