const eraseKey = '\u007f';

function sharedLength(before: readonly string[], after: readonly string[]): number {
  let length = 0;
  while (length < before.length && length < after.length && before[length] === after[length]) {
    length += 1;
  }
  return length;
}

export function keystrokesBetween(before: string, after: string): readonly string[] {
  const oldCharacters = Array.from(before);
  const newCharacters = Array.from(after);
  const kept = sharedLength(oldCharacters, newCharacters);
  const erased = Array.from({ length: oldCharacters.length - kept }, () => eraseKey);
  const typed = newCharacters.slice(kept).join('').replaceAll('\n', '\r');
  return typed === '' ? erased : [...erased, typed];
}
