export type Shortcut =
  | { readonly kind: 'palette' }
  | { readonly kind: 'toggle-sidebar' }
  | { readonly kind: 'close-tab' }
  | { readonly kind: 'tab'; readonly index: number }
  | { readonly kind: 'next-waiting' };

export type ShortcutKeys = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>;

const commandShortcuts: Readonly<Record<string, Shortcut>> = {
  k: { kind: 'palette' },
  b: { kind: 'toggle-sidebar' },
};

const altShortcuts: Readonly<Record<string, Shortcut>> = {
  KeyW: { kind: 'close-tab' },
  KeyN: { kind: 'next-waiting' },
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

export function shortcutOf(event: ShortcutKeys): Shortcut | null {
  if (event.shiftKey) return null;
  const command = event.ctrlKey || event.metaKey;
  if (command && !event.altKey) {
    const letter = letterOf(event);
    return letter === null ? null : (commandShortcuts[letter] ?? null);
  }
  if (event.altKey && !command) {
    const index = tabIndexOf(event.code);
    if (index !== null) return { kind: 'tab', index };
    return altShortcuts[event.code] ?? null;
  }
  return null;
}
