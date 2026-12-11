import type { CardFileEntry } from '@tracker/core/types';

export function searchWordsOf(query: string): readonly string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
}

export function filesMatching(
  files: readonly CardFileEntry[],
  query: string,
): readonly CardFileEntry[] {
  const words = searchWordsOf(query);
  if (words.length === 0) return files;
  return files.filter((file) => {
    const haystack = `${file.dir}/${file.name}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export interface NameSegment {
  readonly start: number;
  readonly text: string;
  readonly matched: boolean;
}

export function highlightedSegments(name: string, query: string): readonly NameSegment[] {
  const lower = name.toLowerCase();
  const marked = new Array<boolean>(name.length).fill(false);
  for (const word of searchWordsOf(query)) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + 1)) {
      marked.fill(true, at, at + word.length);
    }
  }
  const segments: NameSegment[] = [];
  for (let index = 0; index < name.length; index += 1) {
    const matched = marked[index] === true;
    const last = segments[segments.length - 1];
    if (last !== undefined && last.matched === matched) {
      segments[segments.length - 1] = {
        start: last.start,
        text: last.text + name.charAt(index),
        matched,
      };
    } else {
      segments.push({ start: index, text: name.charAt(index), matched });
    }
  }
  return segments;
}
