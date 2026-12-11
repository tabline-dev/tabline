import type { KeyboardEvent, MouseEvent } from 'react';
import { appendSpoken } from '../workbench/dictation.ts';
import type { Dictation } from '../workbench/use-dictation.ts';

function MicrophoneIcon() {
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
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}

export function stopDictationOnEscape(dictation: Dictation) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !dictation.listening) return;
    event.preventDefault();
    event.stopPropagation();
    dictation.stop();
  };
}

export interface DictatedField {
  readonly value: string;
  readonly className: string;
}

export function dictatedField(dictation: Dictation, text: string): DictatedField {
  return {
    value: appendSpoken(text, dictation.interim),
    className: dictation.interim === '' ? '' : ' compose-field-interim',
  };
}

export function keepFocusWhereItIs(event: MouseEvent<HTMLElement>): void {
  event.preventDefault();
}

const reconnectingLabel = 'Reconnecting…';

function dictateButtonStateClass(dictation: Dictation): string {
  if (dictation.reconnecting) return ' dictate-button-listening dictate-button-reconnecting';
  return dictation.listening ? ' dictate-button-listening' : '';
}

export interface DictateButtonProps {
  readonly dictation: Dictation;
  readonly keepsFieldFocused?: boolean;
}

export function DictateButton({ dictation, keepsFieldFocused = false }: DictateButtonProps) {
  const label = dictation.listening ? 'Stop dictation' : 'Dictate';
  return (
    <button
      type="button"
      className={`compose-tool dictate-button${dictateButtonStateClass(dictation)}`}
      aria-label={label}
      title={dictation.reconnecting ? reconnectingLabel : label}
      onClick={dictation.toggle}
      {...(keepsFieldFocused
        ? { onPointerDown: keepFocusWhereItIs, onMouseDown: keepFocusWhereItIs }
        : {})}
      onKeyDown={stopDictationOnEscape(dictation)}
    >
      <MicrophoneIcon />
    </button>
  );
}

export function DictationNotice({ dictation }: { readonly dictation: Dictation }) {
  return (
    <p
      className={`dictation-notice${dictation.reconnecting ? ' dictation-notice-quiet' : ''}`}
      role="status"
    >
      {dictation.reconnecting ? reconnectingLabel : dictation.message}
    </p>
  );
}
