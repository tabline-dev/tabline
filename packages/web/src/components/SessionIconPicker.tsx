import { isSessionIcon } from '@tracker/core/types';
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { readySessionIconColumns, readySessionIcons } from '../workbench/session-icon.ts';

const iconProblem = 'Enter a single emoji.';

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
    <fieldset className="session-icon-picker">
      <legend className="session-settings-heading">Icon</legend>
      <p className="session-settings-hint">{icon === null ? 'No icon' : `Current icon: ${icon}`}</p>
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
      <button
        type="button"
        disabled={icon === null}
        onClick={() => {
          onChange(null);
        }}
      >
        Remove icon
      </button>
    </fieldset>
  );
}
