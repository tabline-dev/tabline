export type Shortcut =
  | { readonly kind: 'card-picker' }
  | { readonly kind: 'close-tab' }
  | { readonly kind: 'session-settings' }
  | { readonly kind: 'tab'; readonly index: number }
  | { readonly kind: 'next-waiting' }
  | { readonly kind: 'toggle-explorer' }
  | { readonly kind: 'move-tab'; readonly offset: -1 | 1 };

export type ShortcutKeys = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>;

export type FocusContext = 'terminal' | 'text-field' | 'other';

export function focusContextOf(element: Element | null): FocusContext {
  if (element === null) return 'other';
  if (element.closest('.xterm') !== null) return 'terminal';
  if (element.matches('input, textarea, select')) return 'text-field';
  const editable = element.closest('[contenteditable]:not([contenteditable="false"])');
  return editable === null ? 'other' : 'text-field';
}

const commandShortcuts: Readonly<Record<string, Shortcut>> = {
  k: { kind: 'card-picker' },
};

const altShortcuts: Readonly<Record<string, Shortcut>> = {
  KeyW: { kind: 'close-tab' },
  Comma: { kind: 'session-settings' },
  KeyN: { kind: 'next-waiting' },
  KeyE: { kind: 'toggle-explorer' },
};

function letterOf({ key, code }: ShortcutKeys): string | null {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  const physical = /^Key([A-Z])$/.exec(code)?.[1];
  return physical === undefined ? null : physical.toLowerCase();
}

function tabIndexOf(code: string): number | null {
  const digit = /^Digit([1-9])$/.exec(code)?.[1];
  return digit === undefined ? null : Number(digit) - 1;
}

const tabMoves: Readonly<Record<string, Shortcut>> = {
  ArrowLeft: { kind: 'move-tab', offset: -1 },
  ArrowRight: { kind: 'move-tab', offset: 1 },
};

function tabMoveOf(event: ShortcutKeys, focusContext: FocusContext): Shortcut | null {
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
  if (focusContext === 'text-field') return null;
  return tabMoves[event.code] ?? null;
}

export function shortcutOf(
  event: ShortcutKeys,
  focusContext: FocusContext = 'other',
): Shortcut | null {
  if (event.shiftKey) return tabMoveOf(event, focusContext);
  const command = event.ctrlKey || event.metaKey;
  if (command && !event.altKey) {
    if (focusContext === 'terminal') return null;
    const letter = letterOf(event);
    return letter === null ? null : (commandShortcuts[letter] ?? null);
  }
  if (event.altKey && !command) {
    if (focusContext === 'text-field') return null;
    if (focusContext === 'terminal' && event.key === 'Dead') return null;
    const index = tabIndexOf(event.code);
    if (index !== null) return { kind: 'tab', index };
    return altShortcuts[event.code] ?? null;
  }
  return null;
}

export const shortcutReference: readonly { readonly keys: string; readonly action: string }[] = [
  { keys: 'Ctrl+K', action: 'Open a card' },
  { keys: 'Alt+W', action: 'Close tab' },
  { keys: 'Alt+,', action: 'Session settings of the tab' },
  { keys: 'Alt+1…9', action: 'Go to tab' },
  { keys: 'Alt+N', action: 'Next card that needs you' },
  { keys: 'Alt+E', action: 'Show or hide the Explorer' },
  { keys: 'Alt+Shift+←/→', action: 'Move tab' },
];
