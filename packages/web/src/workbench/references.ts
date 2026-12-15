import type { StepQueueMark, StepStatus } from '@tracker/core/step-status';

export type ReferenceKind = 'step' | 'note';

export interface Reference {
  readonly kind: ReferenceKind;
  readonly number: number;
  readonly substep?: number;
  readonly list?: string;
}

export interface TextSegment {
  readonly text: string;
  readonly reference: Reference | null;
}

export type ReferenceExists = (reference: Reference) => boolean;

const longestRange = 50;
const russianEndings = '(?:а|у|ом|е|ы|и|ов|ам|ами|ах)?';
const stepWords = `steps?|items?|пункт${russianEndings}|шаг${russianEndings}`;
const noteWords = 'notes?|заметк(?:а|и|е|у|ой|ою|ам|ами|ах)|заметок';
const space = '[\\p{Zs}\\t]';
const numberAtEnd = `(\\p{N}+(?:\\.\\p{N}+)?)(?![\\p{L}\\p{N}_]|\\.\\p{N})`;

const referenceStart = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:(${stepWords})|(${noteWords}))${space}+#?${numberAtEnd}`,
  'giu',
);
const rangeEnd = new RegExp(`${space}*[-–]${space}*${numberAtEnd}`, 'uy');
const namedList = new RegExp(
  `${space}+(?:(?:of|in|from)${space}+(?:the${space}+)?list|(?:(?:в|из)${space}+)?спис(?:ка|ке|ок))${space}+(?:["«]([^"«»\\n]+)["»]|([\\p{L}\\p{N}_]+(?:[.-][\\p{L}\\p{N}_]+)*))`,
  'iuy',
);
const nextInList = new RegExp(
  `(?:${space}*,${space}*(?:(?:and|и)${space}+)?|${space}+(?:and|и)${space}+)#?${numberAtEnd}`,
  'iuy',
);

interface NumberMatch {
  readonly start: number;
  readonly end: number;
  readonly value: number;
  readonly substep: number | null;
}

function numberMatchOf(match: RegExpExecArray): NumberMatch | null {
  const digits = match[match.length - 1];
  if (digits === undefined) return null;
  const end = match.index + match[0].length;
  const [whole, part] = digits.split('.');
  return {
    start: end - digits.length,
    end,
    value: Number(whole),
    substep: part === undefined ? null : Number(part),
  };
}

function matchAt(pattern: RegExp, text: string, index: number): NumberMatch | null {
  pattern.lastIndex = index;
  const match = pattern.exec(text);
  return match === null ? null : numberMatchOf(match);
}

function rangeAfter(text: string, first: NumberMatch): NumberMatch | null {
  const last = matchAt(rangeEnd, text, first.end);
  if (last === null || first.substep !== null || last.substep !== null) return null;
  const span = last.value - first.value + 1;
  return span >= 2 && span <= longestRange ? last : null;
}

interface FoundReference {
  readonly start: number;
  readonly end: number;
  readonly reference: Reference;
}

function referencesFrom(
  text: string,
  match: RegExpExecArray,
  kind: ReferenceKind,
): { readonly found: FoundReference[]; readonly end: number } {
  const first = numberMatchOf(match);
  if (first === null) return { found: [], end: match.index + match[0].length };
  const found: FoundReference[] = [];
  const add = (start: number, number: NumberMatch) => {
    found.push({
      start,
      end: number.end,
      reference: {
        kind,
        number: number.value,
        ...(number.substep === null ? {} : { substep: number.substep }),
      },
    });
  };
  const addWithRange = (start: number, number: NumberMatch): number => {
    add(start, number);
    const last = rangeAfter(text, number);
    if (last === null) return number.end;
    add(last.start, last);
    return last.end;
  };
  let end = addWithRange(match.index, first);
  for (let next = matchAt(nextInList, text, end); next !== null; ) {
    end = addWithRange(next.start, next);
    next = matchAt(nextInList, text, end);
  }
  if (kind !== 'step') return { found, end };
  namedList.lastIndex = end;
  const list = namedList.exec(text);
  const name = list?.[1] ?? list?.[2];
  if (list === null || name === undefined) return { found, end };
  const listEnd = end + list[0].length;
  return {
    found: found.map((each, index) => ({
      ...each,
      end: index === found.length - 1 ? listEnd : each.end,
      reference: { ...each.reference, list: name },
    })),
    end: listEnd,
  };
}

function foundReferences(text: string): FoundReference[] {
  const found: FoundReference[] = [];
  referenceStart.lastIndex = 0;
  for (let match = referenceStart.exec(text); match !== null; ) {
    const kind: ReferenceKind = match[1] === undefined ? 'note' : 'step';
    const { found: listed, end } = referencesFrom(text, match, kind);
    found.push(...listed);
    referenceStart.lastIndex = end;
    match = referenceStart.exec(text);
  }
  return found;
}

export function referenceSegments(text: string, exists: ReferenceExists): TextSegment[] {
  const segments: TextSegment[] = [];
  let plainStart = 0;
  for (const { start, end, reference } of foundReferences(text)) {
    if (!exists(reference)) continue;
    if (start > plainStart) segments.push({ text: text.slice(plainStart, start), reference: null });
    segments.push({ text: text.slice(start, end), reference });
    plainStart = end;
  }
  if (plainStart < text.length) segments.push({ text: text.slice(plainStart), reference: null });
  return segments;
}

export function referenceNumber(reference: Reference): string {
  const substep = reference.substep === undefined ? '' : `.${String(reference.substep)}`;
  return `${String(reference.number)}${substep}`;
}

export function referenceLabel(reference: Reference): string {
  const list = reference.list === undefined ? '' : ` of list ${reference.list}`;
  return `Go to ${reference.kind} ${referenceNumber(reference)}${list}`;
}

export type ReferencedStepState = 'done' | 'in progress' | 'paused' | 'queued' | 'open';

export interface ReferenceSummary {
  readonly heading: string;
  readonly text: string;
  readonly state?: ReferencedStepState;
}

const longestSummaryText = 80;

export function referencedStepStateOf(
  status: StepStatus,
  queueMark: StepQueueMark | undefined,
): ReferencedStepState {
  if (status === 'done' || status === 'paused') return status;
  if (status === 'in-progress' || status === 'needs-you') return 'in progress';
  return queueMark?.kind === 'queued' || queueMark?.kind === 'up-next' ? 'queued' : 'open';
}

function summaryTextOf(text: string): string {
  const oneLine = text.replace(/\s+/gu, ' ').trim();
  return oneLine.length <= longestSummaryText
    ? oneLine
    : `${oneLine.slice(0, longestSummaryText - 1)}…`;
}

export function referenceSummaryOf(
  reference: Reference,
  text: string,
  state?: ReferencedStepState,
): ReferenceSummary {
  const kind = reference.kind === 'step' ? 'Step' : 'Note';
  const list = reference.list === undefined ? '' : ` of list ${reference.list}`;
  return {
    heading: `${kind} ${referenceNumber(reference)}${list}`,
    text: summaryTextOf(text),
    ...(state === undefined ? {} : { state }),
  };
}

export interface ReferenceLinks {
  readonly exists: ReferenceExists;
  readonly follow: (reference: Reference) => void;
  readonly describe?: (reference: Reference) => ReferenceSummary | null;
}
