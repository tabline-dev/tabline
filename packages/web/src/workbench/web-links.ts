export interface WebTextSegment {
  readonly text: string;
  readonly url: string | null;
}

const webAddress = /\bhttps?:\/\/[^\s<>"«»“”`]+/giu;
const closingPunctuation = /[.,:;!?…'’*_)\]}]$/u;
const openingOf: Readonly<Record<string, string>> = { ')': '(', ']': '[', '}': '{' };

function closesPairInside(address: string): boolean {
  const closing = address.slice(-1);
  const opening = openingOf[closing];
  if (opening === undefined) return false;
  return address.split(opening).length >= address.split(closing).length;
}

function withoutClosingPunctuation(address: string): string {
  let trimmed = address;
  while (closingPunctuation.test(trimmed) && !closesPairInside(trimmed)) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed;
}

export function webTextSegments(text: string): WebTextSegment[] {
  const segments: WebTextSegment[] = [];
  let plainStart = 0;
  for (const match of text.matchAll(webAddress)) {
    const url = withoutClosingPunctuation(match[0]);
    if (!URL.canParse(url)) continue;
    if (match.index > plainStart) {
      segments.push({ text: text.slice(plainStart, match.index), url: null });
    }
    segments.push({ text: url, url });
    plainStart = match.index + url.length;
  }
  if (plainStart < text.length) segments.push({ text: text.slice(plainStart), url: null });
  return segments;
}
