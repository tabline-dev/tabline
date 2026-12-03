import { suspendingKeyOf } from './terminal-keys.ts';

export type KeyRowKey = 'escape' | 'tab' | 'left' | 'up' | 'down' | 'right';

export interface KeyRowModes {
  readonly control: boolean;
  readonly applicationCursor: boolean;
}

export type ControlledInput =
  | { readonly kind: 'send'; readonly data: string }
  | { readonly kind: 'kept-away'; readonly key: string };

const escapeCharacter = '\u001b';
const arrowFinals: Readonly<Record<'up' | 'down' | 'right' | 'left', string>> = {
  up: 'A',
  down: 'B',
  right: 'C',
  left: 'D',
};
const controlPunctuation: Readonly<Record<string, string>> = {
  ' ': '\u0000',
  '@': '\u0000',
  '[': escapeCharacter,
  ']': '\u001d',
  '^': '\u001e',
  _: '\u001f',
  '?': '\u007f',
};

export function keyRowInput(key: KeyRowKey, modes: KeyRowModes): string {
  if (key === 'escape') return escapeCharacter;
  if (key === 'tab') return '\t';
  const final = arrowFinals[key];
  if (modes.control) return `${escapeCharacter}[1;5${final}`;
  return `${escapeCharacter}${modes.applicationCursor ? 'O' : '['}${final}`;
}

export function controlledInput(data: string): ControlledInput {
  const keptAway = suspendingKeyOf({ key: data, code: '', ctrlKey: true, metaKey: false });
  if (keptAway !== null) return { kind: 'kept-away', key: keptAway };
  if (/^[a-z]$/i.test(data)) {
    return { kind: 'send', data: String.fromCharCode(data.toUpperCase().charCodeAt(0) - 64) };
  }
  return { kind: 'send', data: controlPunctuation[data] ?? data };
}
