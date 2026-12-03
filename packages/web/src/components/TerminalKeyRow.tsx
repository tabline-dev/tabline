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

export interface TerminalKeyRowProps {
  readonly control: boolean;
  readonly onKey: (key: KeyRowKey) => void;
  readonly onControlToggle: () => void;
}

export function TerminalKeyRow({ control, onKey, onControlToggle }: TerminalKeyRowProps) {
  return (
    <fieldset className="terminal-key-row" aria-label="Terminal keys">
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
