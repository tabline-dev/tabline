import { type CardFileEntry, fileSizeText } from '@tracker/core/types';
import { type KeyboardEvent, useRef, useState } from 'react';
import { listCardFiles } from '../api/client.ts';
import { useLive } from '../api/use-live.ts';
import { dateTime, timeSince } from '../time.ts';
import { filesMatching, highlightedSegments } from '../workbench/file-search.ts';
import { allSessionFilesSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useFileActions } from '../workbench/use-file-actions.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { FileIcon } from './Attachments.tsx';
import { FilePreview } from './FilePreview.tsx';
import { LineIcon } from './LineIcon.tsx';
import { LiveStatus } from './LiveStatus.tsx';

export const noFilesYet = 'Files the session writes appear here.';

const allFilesTitles = {
  shared: 'Showing files shared with you; show every file the session changed',
  all: 'Showing every file the session changed; show only files shared with you',
} as const;

export function AllFilesToggle() {
  const showingAll = useStoredSetting(allSessionFilesSetting);
  return (
    <button
      type="button"
      className="pane-button"
      aria-label="Show all session files"
      title={allFilesTitles[showingAll ? 'all' : 'shared']}
      aria-pressed={showingAll}
      onClick={() => {
        allSessionFilesSetting.write(!showingAll);
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M2 3.5h5l1.5 1.5H14v7.5H2zM2 7h12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

export function FilesPane({
  cardId,
  labelsSessions,
}: {
  readonly cardId: number;
  readonly labelsSessions: boolean;
}) {
  const files = useLive(`files:card:${String(cardId)}`, () => listCardFiles(cardId));
  const now = useMinuteClock();
  const showingAll = useStoredSetting(allSessionFilesSetting);
  const [query, setQuery] = useState('');
  const searchField = useRef<HTMLInputElement>(null);
  const focusSearchOnFind = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      searchField.current?.focus();
      searchField.current?.select();
    }
  };
  const clearSearch = () => {
    setQuery('');
    searchField.current?.focus();
  };
  const shown =
    files.status === 'ready' ? files.value.filter((file) => showingAll || file.offered) : [];
  const visible = filesMatching(shown, query);
  return (
    <section className="files-pane" aria-label="Files" tabIndex={-1} onKeyDown={focusSearchOnFind}>
      {files.status !== 'ready' ? (
        <LiveStatus live={files} />
      ) : files.value.length === 0 ? (
        <p className="muted">{noFilesYet}</p>
      ) : shown.length === 0 ? (
        <p className="muted files-notice">
          Nothing shared yet.
          <button
            type="button"
            className="files-clear-search"
            onClick={() => {
              allSessionFilesSetting.write(true);
            }}
          >
            {`Show all ${String(files.value.length)} files`}
          </button>
        </p>
      ) : (
        <>
          <input
            ref={searchField}
            type="search"
            className="files-search"
            aria-label="Search files"
            placeholder="Search by name or folder"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query !== '') {
                event.preventDefault();
                event.stopPropagation();
                setQuery('');
              }
            }}
          />
          {visible.length === 0 ? (
            <p className="muted files-notice">
              No files match
              <button type="button" className="files-clear-search" onClick={clearSearch}>
                Clear search
              </button>
            </p>
          ) : (
            <ul className="session-files">
              {visible.map((file) => (
                <li key={file.id} className="session-file">
                  <SessionFileRow
                    file={file}
                    now={now}
                    labelsSession={labelsSessions}
                    query={query}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function HighlightedName({ name, query }: { readonly name: string; readonly query: string }) {
  return (
    <>
      {highlightedSegments(name, query).map((segment) =>
        segment.matched ? (
          <mark key={segment.start}>{segment.text}</mark>
        ) : (
          <span key={segment.start}>{segment.text}</span>
        ),
      )}
    </>
  );
}

function sessionNameOf(file: CardFileEntry): string {
  return file.sessionTitle ?? `Session ${file.sessionId.slice(0, 8)}`;
}

function SessionFileRow({
  file,
  now,
  labelsSession,
  query,
}: {
  readonly file: CardFileEntry;
  readonly now: number;
  readonly labelsSession: boolean;
  readonly query: string;
}) {
  const { failure, download, openOnComputer } = useFileActions(file.id);
  const [previewing, setPreviewing] = useState(false);
  const details = (
    <>
      <span className="session-file-icon">
        <FileIcon />
      </span>
      <span className="session-file-text">
        <span className="session-file-line">
          <span className="session-file-name">
            <HighlightedName name={file.name} query={query} />
          </span>
          {file.dir !== '' && <span className="session-file-dir">{file.dir}</span>}
        </span>
        <span className="session-file-line session-file-meta">
          <span>{file.size === null ? 'Deleted' : fileSizeText(file.size)}</span>
          <span title={dateTime(file.lastChangedAt)}>{timeSince(file.lastChangedAt, now)}</span>
          {labelsSession && <span className="session-file-session">{sessionNameOf(file)}</span>}
          {failure !== null && <span className="session-file-failed">{failure}</span>}
        </span>
        {file.offered && (
          <span className="session-file-offer">{`Shared as ${file.title ?? file.name}`}</span>
        )}
      </span>
    </>
  );
  if (!file.exists) return <div className="session-file-row session-file-gone">{details}</div>;
  return (
    <div className="session-file-entry">
      <button
        type="button"
        className="session-file-row session-file-open"
        aria-label={`Preview ${file.name}`}
        title={`Preview ${file.name}`}
        onClick={(event) => {
          event.currentTarget.focus();
          setPreviewing(true);
        }}
      >
        {details}
      </button>
      {openOnComputer !== null && (
        <button
          type="button"
          className="session-file-action"
          aria-label={`Open ${file.name} on this computer`}
          title={`Open ${file.name} on this computer, in its own program`}
          onClick={openOnComputer}
        >
          <LineIcon className="session-file-open-icon" size={16}>
            <path d="M14 4h6v6" />
            <path d="m20 4-9 9" />
            <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
          </LineIcon>
        </button>
      )}
      <button
        type="button"
        className="session-file-action"
        aria-label={`Download ${file.name}`}
        title={`Download ${file.name}`}
        onClick={download}
      >
        <DownloadIcon />
      </button>
      {previewing && (
        <FilePreview
          file={file}
          onClose={() => {
            setPreviewing(false);
          }}
        />
      )}
    </div>
  );
}

function DownloadIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}
