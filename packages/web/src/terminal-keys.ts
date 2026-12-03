export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey'> &
  Partial<Pick<KeyboardEvent, 'getModifierState'>>;

const keysByCode: Readonly<Record<string, string>> = { KeyZ: 'Z', Backslash: '\\' };
const keptAwayKeys = new Set([...Object.values(keysByCode), '4']);

function typedKeyOf(press: KeyPress): string | undefined {
  if (/^[\x21-\x7e]$/.test(press.key)) return press.key.toUpperCase();
  return keysByCode[press.code];
}

function typesWithAltGraph(press: KeyPress): boolean {
  return press.altKey || press.getModifierState?.('AltGraph') === true;
}

export function suspendingKeyOf(press: KeyPress): string | null {
  if (!press.ctrlKey && !press.metaKey) return null;
  if (typesWithAltGraph(press)) return null;
  const key = typedKeyOf(press);
  if (key === undefined || !keptAwayKeys.has(key)) return null;
  if (key === '4' && !press.ctrlKey) return null;
  return `${press.ctrlKey ? 'Ctrl' : 'Cmd'}+${key}`;
}
