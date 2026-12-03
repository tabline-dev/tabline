export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey'>;

const keysByCode: Readonly<Record<string, string>> = { KeyZ: 'Z', Backslash: '\\' };
const keptAwayKeys = new Set(Object.values(keysByCode));

function typedKeyOf(press: KeyPress): string | undefined {
  if (/^[\x21-\x7e]$/.test(press.key)) return press.key.toUpperCase();
  return keysByCode[press.code];
}

export function suspendingKeyOf(press: KeyPress): string | null {
  if (!press.ctrlKey && !press.metaKey) return null;
  const key = typedKeyOf(press);
  if (key === undefined || !keptAwayKeys.has(key)) return null;
  return `${press.ctrlKey ? 'Ctrl' : 'Cmd'}+${key}`;
}
