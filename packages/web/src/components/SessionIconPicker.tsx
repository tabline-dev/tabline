import { isSessionIcon, sessionImageIconHash } from '@tracker/core/types';
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { uploadSessionIcon } from '../api/client.ts';
import { readySessionIconColumns, readySessionIcons } from '../workbench/session-icon.ts';
import { squareSessionPhoto } from '../workbench/session-photo.ts';
import { LineIcon } from './LineIcon.tsx';
import { SessionPhoto } from './SessionIcon.tsx';

const iconProblem = 'Enter a single emoji.';
const photoTypes = 'image/png,image/jpeg,image/webp,image/gif';

export interface SessionIconPickerProps {
  readonly icon: string | null;
  readonly onChange: (icon: string | null) => void;
}

function indexAfterKey(index: number, key: string): number | null {
  const last = readySessionIcons.length - 1;
  switch (key) {
    case 'ArrowRight':
      return Math.min(index + 1, last);
    case 'ArrowLeft':
      return Math.max(index - 1, 0);
    case 'ArrowDown':
      return index + readySessionIconColumns > last ? index : index + readySessionIconColumns;
    case 'ArrowUp':
      return index - readySessionIconColumns < 0 ? index : index - readySessionIconColumns;
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function PhotoUpload({ icon, onChange }: SessionIconPickerProps) {
  const chooser = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const currentHash = icon === null ? null : sessionImageIconHash(icon);
  const takePhoto = async (file: File) => {
    setUploading(true);
    setProblem(null);
    try {
      onChange(await uploadSessionIcon(await squareSessionPhoto(file)));
    } catch (error) {
      setProblem(`Could not use this photo: ${messageOf(error)}`);
    } finally {
      setUploading(false);
    }
  };
  return (
    <>
      <div className="session-icon-photo">
        {currentHash !== null && <SessionPhoto contentHash={currentHash} label="Current photo" />}
        <button
          type="button"
          className="session-icon-upload"
          disabled={uploading}
          onClick={() => {
            chooser.current?.click();
          }}
        >
          <LineIcon className="session-icon-upload-icon" size={16}>
            <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
            <circle cx="9" cy="10" r="1.8" />
            <path d="m20.5 16-5-5-8.5 8.5" />
          </LineIcon>
          {uploading ? 'Uploading…' : 'Upload photo'}
        </button>
        <input
          ref={chooser}
          type="file"
          hidden
          accept={photoTypes}
          aria-label="Photo file"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file !== undefined) void takePhoto(file);
          }}
        />
      </div>
      {problem !== null && (
        <p role="status" className="session-icon-photo-problem">
          {problem}
        </p>
      )}
    </>
  );
}

export function SessionIconPicker({ icon, onChange }: SessionIconPickerProps) {
  const currentIndex = icon === null ? -1 : readySessionIcons.indexOf(icon);
  const [focusIndex, setFocusIndex] = useState(Math.max(currentIndex, 0));
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const problemId = useId();
  const grid = useRef<HTMLFieldSetElement>(null);
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = indexAfterKey(index, event.key);
    if (next === null) return;
    event.preventDefault();
    setFocusIndex(next);
    grid.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };
  const commitDraft = () => {
    const typed = draft.trim();
    if (!isSessionIcon(typed)) {
      setProblem(iconProblem);
      return;
    }
    setProblem(null);
    setDraft('');
    onChange(typed);
  };
  return (
    <div className="session-icon-picker">
      <fieldset ref={grid} aria-label="Ready icons" className="session-icon-grid">
        {readySessionIcons.map((emoji, index) => (
          <button
            key={emoji}
            type="button"
            className="session-icon-option"
            aria-label={`Icon ${String(index + 1)} ${emoji}`}
            aria-pressed={index === currentIndex}
            tabIndex={index === focusIndex ? 0 : -1}
            onFocus={() => {
              setFocusIndex(index);
            }}
            onKeyDown={(event) => {
              moveFocus(event, index);
            }}
            onClick={() => {
              onChange(emoji);
            }}
          >
            {emoji}
          </button>
        ))}
      </fieldset>
      <div className="session-icon-custom">
        <label>
          Any emoji
          <input
            type="text"
            value={draft}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={problem !== null}
            {...(problem === null ? {} : { 'aria-describedby': problemId })}
            onChange={(event) => {
              setDraft(event.target.value);
              setProblem(null);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              commitDraft();
            }}
          />
        </label>
        <button type="button" onClick={commitDraft}>
          Use
        </button>
      </div>
      {problem !== null && (
        <p id={problemId} role="alert" className="error">
          {problem}
        </p>
      )}
      <PhotoUpload icon={icon} onChange={onChange} />
      <button
        type="button"
        disabled={icon === null}
        onClick={() => {
          onChange(null);
        }}
      >
        Remove icon
      </button>
    </div>
  );
}
