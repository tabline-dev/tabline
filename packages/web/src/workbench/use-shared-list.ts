import { useState } from 'react';

function sharedWith<T>(previous: readonly T[], next: readonly T[]): readonly T[] {
  if (next.length === previous.length && next.every((item, index) => item === previous[index])) {
    return previous;
  }
  const known = new Map(previous.map((item) => [JSON.stringify(item), item] as const));
  const shared = next.map((item) => known.get(JSON.stringify(item)) ?? item);
  const unchanged =
    shared.length === previous.length && shared.every((item, index) => item === previous[index]);
  return unchanged ? previous : shared;
}

export function useSharedList<T>(next: readonly T[]): readonly T[] {
  const [kept, setKept] = useState(next);
  const shared = sharedWith(kept, next);
  if (shared !== kept) setKept(shared);
  return shared;
}
