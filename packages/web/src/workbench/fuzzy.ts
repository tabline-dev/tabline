const matchPoints = 1;
const contiguousBonus = 3;
const wordStartBonus = 5;

function startsWord(text: string, index: number): boolean {
  return index === 0 || !/[a-z0-9]/.test(text.charAt(index - 1));
}

export function fuzzyScore(query: string, text: string): number | null {
  const needle = query.toLowerCase();
  const haystack = text.toLowerCase();
  let score = 0;
  let searchFrom = 0;
  let previousIndex = -2;
  let firstIndex = 0;
  for (const [position, character] of needle.split('').entries()) {
    const index = haystack.indexOf(character, searchFrom);
    if (index === -1) return null;
    if (position === 0) firstIndex = index;
    score += matchPoints;
    if (index === previousIndex + 1) score += contiguousBonus;
    if (startsWord(haystack, index)) score += wordStartBonus;
    previousIndex = index;
    searchFrom = index + 1;
  }
  return needle === '' ? 0 : score - firstIndex;
}

export function fuzzyRank<T>(
  query: string,
  items: readonly T[],
  textOf: (item: T) => string,
): readonly T[] {
  return items
    .map((item, position) => ({ item, position, score: fuzzyScore(query, textOf(item)) }))
    .filter((entry): entry is { item: T; position: number; score: number } => entry.score !== null)
    .sort((left, right) => right.score - left.score || left.position - right.position)
    .map((entry) => entry.item);
}
