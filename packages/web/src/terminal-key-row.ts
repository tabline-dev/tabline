import { suspendingKeyOf } from './terminal-keys.ts';

export type KeyRowKey = 'escape' | 'tab' | 'left' | 'up' | 'down' | 'right';

export interface KeyRowModes {
  readonly control: boolean;
  readonly applicationCursor: boolean;
}

export interface ControlledInput {
  readonly data: string;
  readonly keptAway: string | null;
}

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

function controlCharacterOf(character: string): string {
  if (/^[a-z]$/i.test(character)) {
    return String.fromCharCode(character.toUpperCase().charCodeAt(0) - 64);
  }
  return controlPunctuation[character] ?? character;
}

export function controlledInput(data: string): ControlledInput {
  const [first = '', ...rest] = Array.from(data);
  const remainder = rest.join('');
  const keptAway = suspendingKeyOf({ key: first, code: '', ctrlKey: true, metaKey: false });
  if (keptAway !== null) return { data: remainder, keptAway };
  return { data: controlCharacterOf(first) + remainder, keptAway: null };
}

export function isControllable(data: string): boolean {
  return data !== '' && !data.startsWith(escapeCharacter);
}
