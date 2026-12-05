import type { SyntheticEvent } from 'react';
import type { KeyRowKey } from '../terminal-key-row.ts';

const keys: readonly (readonly [KeyRowKey, string, string])[] = [
  ['escape', 'Escape', 'Esc'],
  ['tab', 'Tab', 'Tab'],
  ['left', 'Left', '←'],
  ['up', 'Up', '↑'],
  ['down', 'Down', '↓'],
  ['right', 'Right', '→'],
];

function keepFocusInTerminal(event: SyntheticEvent): void {
  event.preventDefault();
}

export interface TerminalKeysToggleProps {
  readonly shown: boolean;
  readonly controlLatched: boolean;
  readonly controls: string;
  readonly onToggle: () => void;
}

export function TerminalKeysToggle({
  shown,
  controlLatched,
  controls,
  onToggle,
}: TerminalKeysToggleProps) {
  return (
    <button
      type="button"
      className={`terminal-keys-toggle${controlLatched ? ' terminal-keys-toggle-latched' : ''}`}
      aria-label={shown ? 'Hide terminal keys' : 'Show terminal keys'}
      aria-expanded={shown}
      aria-controls={shown ? controls : undefined}
      title={controlLatched ? 'Ctrl is on for the next key' : undefined}
      onPointerDown={keepFocusInTerminal}
      onMouseDown={keepFocusInTerminal}
      onClick={onToggle}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
        <rect x="2.5" y="6" width="19" height="12" rx="2" />
        <path d="M6 9.5h1M9.5 9.5h1M13 9.5h1M16.5 9.5h1M6 12.5h1M17 12.5h1M9 15h6" />
      </svg>
    </button>
  );
}

export interface TerminalKeyRowProps {
  readonly id?: string;
  readonly control: boolean;
  readonly onKey: (key: KeyRowKey) => void;
  readonly onControlToggle: () => void;
}

export function TerminalKeyRow({ id, control, onKey, onControlToggle }: TerminalKeyRowProps) {
  return (
    <fieldset id={id} className="terminal-key-row" aria-label="Terminal keys">
      <button
        type="button"
        className="terminal-key"
        aria-label="Ctrl"
        aria-pressed={control}
        onPointerDown={keepFocusInTerminal}
        onMouseDown={keepFocusInTerminal}
        onClick={onControlToggle}
      >
        Ctrl
      </button>
      {keys.map(([key, name, label]) => (
        <button
          key={key}
          type="button"
          className="terminal-key"
          aria-label={name}
          onPointerDown={keepFocusInTerminal}
          onMouseDown={keepFocusInTerminal}
          onClick={() => {
            onKey(key);
          }}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}
