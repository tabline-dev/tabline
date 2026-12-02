const contiguousPairWeight = 1_000_000;
const startPenaltyWeight = 1;
const startPenaltyCap = 50;
const wordStartWeight = 100;

function startsWord(text: string, index: number): boolean {
  return index === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(index - 1));
}

export function fuzzyScore(query: string, text: string): number | null {
  const needle = query.toLowerCase();
  if (needle === '') return 0;
  const haystack = text.toLowerCase();
  let previousRow: readonly number[] = [];
  for (let position = 0; position < needle.length; position += 1) {
    const row: number[] = [];
    let bestBeforePrevious = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < haystack.length; index += 1) {
      let score = Number.NEGATIVE_INFINITY;
      if (haystack.charAt(index) === needle.charAt(position)) {
        const wordStart = startsWord(haystack, index) ? wordStartWeight : 0;
        if (position === 0) {
          score = wordStart - Math.min(index, startPenaltyCap) * startPenaltyWeight;
        } else {
          const adjacent =
            (previousRow[index - 1] ?? Number.NEGATIVE_INFINITY) + contiguousPairWeight;
          score = Math.max(adjacent, bestBeforePrevious) + wordStart;
        }
      }
      row.push(score);
      if (index >= 1) {
        bestBeforePrevious = Math.max(
          bestBeforePrevious,
          previousRow[index - 1] ?? Number.NEGATIVE_INFINITY,
        );
      }
    }
    previousRow = row;
  }
  const best = Math.max(...previousRow);
  return Number.isFinite(best) ? best : null;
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
