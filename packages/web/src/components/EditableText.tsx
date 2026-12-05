import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { singleLine } from '../single-line.ts';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';

export interface EditableTextProps {
  readonly value: string;
  readonly label: string;
  readonly onSave: (value: string) => void;
  readonly wraps?: boolean;
  readonly className?: string;
}

export function EditableText({
  value,
  label,
  onSave,
  wraps = false,
  className = '',
}: EditableTextProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const endedByKeyboard = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const editing = draft !== null;
  useEffect(() => {
    if (!editing && endedByKeyboard.current) {
      endedByKeyboard.current = false;
      button.current?.focus();
    }
  }, [editing]);
  if (draft === null) {
    return (
      <button
        ref={button}
        type="button"
        className={`editable ${className}`}
        aria-label={`Edit ${label}`}
        onClick={() => {
          endedByKeyboard.current = false;
          setDraft(value);
        }}
      >
        {value}
      </button>
    );
  }
  const save = () => {
    const next = singleLine(draft);
    if (next !== value && next !== '') onSave(next);
    setDraft(null);
  };
  const saveByKeyboard = () => {
    endedByKeyboard.current = true;
    save();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      endedByKeyboard.current = true;
      setDraft(null);
    }
    if (event.key === 'Enter' && !wraps) {
      event.preventDefault();
      saveByKeyboard();
    }
  };
  const shared = {
    'aria-label': label,
    className: `editable-field ${className}`,
    value: draft,
    autoFocus: true,
    onBlur: () => {
      if (!endedByKeyboard.current) save();
    },
    onKeyDown,
  };
  if (wraps) {
    return (
      <AutoGrowTextArea
        {...shared}
        onEnter={saveByKeyboard}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
      />
    );
  }
  return (
    <input
      {...shared}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
    />
  );
}
