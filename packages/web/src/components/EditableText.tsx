import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { UploadFile } from '../attachment-uploads.ts';
import { singleLine } from '../single-line.ts';
import { StepTextEditor } from './StepTextEditor.tsx';

export interface EditableTextProps {
  readonly value: string;
  readonly label: string;
  readonly onSave: (value: string, attachmentIds: readonly number[]) => void;
  readonly onUpload?: UploadFile | undefined;
  readonly heldFileCount?: number;
  readonly wraps?: boolean;
  readonly className?: string;
  readonly linkedValue?: ReactNode;
}

export function EditableText({
  value,
  label,
  onSave,
  wraps = false,
  className = '',
  linkedValue,
  onUpload,
  heldFileCount = 0,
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
    const startEditing = () => {
      endedByKeyboard.current = false;
      setDraft(value);
    };
    if (linkedValue !== undefined) {
      return (
        <span className={`editable-linked ${className}`}>
          <button
            ref={button}
            type="button"
            className="editable editable-behind"
            aria-label={`Edit ${label}`}
            onClick={startEditing}
          />
          <span className="editable-linked-text">{linkedValue}</span>
        </span>
      );
    }
    return (
      <button
        ref={button}
        type="button"
        className={`editable ${className}`}
        aria-label={`Edit ${label}`}
        onClick={startEditing}
      >
        {value}
      </button>
    );
  }
  if (wraps) {
    return (
      <StepTextEditor
        value={value}
        label={label}
        className={className}
        heldFileCount={heldFileCount}
        onUpload={onUpload}
        onSave={onSave}
        onClose={(byKeyboard) => {
          endedByKeyboard.current = byKeyboard;
          setDraft(null);
        }}
      />
    );
  }
  const save = () => {
    const next = singleLine(draft);
    if (next !== value && next !== '') onSave(next, []);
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
    if (event.key === 'Enter') {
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
  return (
    <input
      {...shared}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
    />
  );
}
