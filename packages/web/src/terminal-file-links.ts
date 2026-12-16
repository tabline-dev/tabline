import type { ILink, ILinkProvider } from '@xterm/xterm';
import {
  type CellLine,
  type CellSpan,
  type PlacedText,
  placedTextOf,
} from './terminal-references.ts';
import type { FileLinks, FindFile, LinkedFile } from './workbench/file-links.ts';

export interface FileMark extends CellSpan {
  readonly file: LinkedFile;
}

interface Piece {
  readonly row: number;
  readonly start: number;
  readonly text: string;
}

interface Mention {
  readonly offset: number;
  readonly text: string;
}

type TextAt = (row: number) => PlacedText | null;

const longestWrap = 4;
const pathPattern = /[^\s"'`«»“”()[\]{}<>|│,;=]+/gu;
const positionAndPunctuation = /(?::\d+(?:[:-]\d+)?)?[.:!?…]*$/u;

function mentionIn(text: string): Mention {
  const offset = text.startsWith('@') ? 1 : 0;
  return { offset, text: text.slice(offset).replace(positionAndPunctuation, '') };
}

function piecesOf(text: string, row: number): Piece[] {
  return Array.from(text.matchAll(pathPattern), (match) => ({
    row,
    start: match.index,
    text: match[0],
  }));
}

function cachedTextAt(lineAt: (row: number) => CellLine | undefined): TextAt {
  const known = new Map<number, PlacedText | null>();
  return (row) => {
    const cached = known.get(row);
    if (cached !== undefined) return cached;
    const line = lineAt(row);
    const placed = line === undefined ? null : placedTextOf(line);
    known.set(row, placed);
    return placed;
  };
}

function marksOver(
  textAt: TextAt,
  pieces: readonly Piece[],
  mention: Mention,
  file: LinkedFile,
): FileMark[] {
  const marks: FileMark[] = [];
  const mentionEnd = mention.offset + mention.text.length;
  let pieceOffset = 0;
  for (const piece of pieces) {
    const from = Math.max(mention.offset - pieceOffset, 0);
    const to = Math.min(mentionEnd - pieceOffset, piece.text.length);
    pieceOffset += piece.text.length;
    const placed = textAt(piece.row);
    const firstColumn = placed?.firstColumns[piece.start + from];
    const lastColumn = placed?.lastColumns[piece.start + to - 1];
    if (to <= from || firstColumn === undefined || lastColumn === undefined) continue;
    marks.push({ row: piece.row, firstColumn, lastColumn, file });
  }
  return marks;
}

function wrappedMarksFrom(textAt: TextAt, firstRow: number, find: FindFile): FileMark[] {
  const firstText = textAt(firstRow)?.text.trimEnd() ?? '';
  const last = piecesOf(firstText, firstRow).at(-1);
  if (last === undefined || last.start + last.text.length !== firstText.length) return [];
  if (find(mentionIn(last.text).text) !== null) return [];
  const pieces = [last];
  let joined = last.text;
  for (let row = firstRow + 1; row < firstRow + longestWrap; row += 1) {
    const text = textAt(row)?.text.trimEnd() ?? '';
    const next = piecesOf(text, row)[0];
    if (next === undefined || text.slice(0, next.start).trim() !== '') return [];
    pieces.push(next);
    joined += next.text;
    const mention = mentionIn(joined);
    const file = find(mention.text);
    if (file !== null) return marksOver(textAt, pieces, mention, file);
    if (next.start + next.text.length !== text.length) return [];
  }
  return [];
}

function continuesWebAddress(textAt: TextAt, piece: Piece): boolean {
  const before = textAt(piece.row)?.text.slice(0, piece.start) ?? '';
  if (before.trim() !== '') return false;
  const previous = textAt(piece.row - 1)?.text.trimEnd() ?? '';
  return /:\/\/\S*$/u.test(previous);
}

function overlaps(one: FileMark, other: FileMark): boolean {
  return one.firstColumn <= other.lastColumn && other.firstColumn <= one.lastColumn;
}

function marksOnRow(textAt: TextAt, row: number, find: FindFile): FileMark[] {
  const marks: FileMark[] = [];
  const addFree = (found: readonly FileMark[]) => {
    for (const mark of found) {
      if (mark.row === row && !marks.some((other) => overlaps(mark, other))) marks.push(mark);
    }
  };
  for (let firstRow = Math.max(row - longestWrap + 1, 0); firstRow <= row; firstRow += 1) {
    addFree(wrappedMarksFrom(textAt, firstRow, find));
  }
  for (const piece of piecesOf(textAt(row)?.text ?? '', row)) {
    if (continuesWebAddress(textAt, piece)) continue;
    const mention = mentionIn(piece.text);
    const file = find(mention.text);
    if (file !== null) addFree(marksOver(textAt, [piece], mention, file));
  }
  return marks;
}

export function visibleFileMarks(
  lineAt: (index: number) => CellLine | undefined,
  viewportY: number,
  rows: number,
  find: FindFile,
): FileMark[] {
  const textAt = cachedTextAt(lineAt);
  return Array.from({ length: rows }, (_, row) => marksOnRow(textAt, viewportY + row, find))
    .flat()
    .map((mark) => ({ ...mark, row: mark.row - viewportY }));
}

export interface FileHovers {
  readonly enter: (mark: FileMark) => void;
  readonly leave: () => void;
}

export function createFileLinkProvider(
  lineAt: (index: number) => CellLine | undefined,
  currentLinks: () => FileLinks | null,
  hovers: FileHovers,
): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const links = currentLinks();
      const marks = links === null ? [] : marksOnRow(cachedTextAt(lineAt), y - 1, links.find);
      if (marks.length === 0) {
        callback(undefined);
        return;
      }
      callback(
        marks.map(
          (mark): ILink => ({
            range: { start: { x: mark.firstColumn + 1, y }, end: { x: mark.lastColumn + 1, y } },
            text: mark.file.path,
            decorations: { underline: true, pointerCursor: true },
            activate() {
              hovers.leave();
              currentLinks()?.open(mark.file);
            },
            hover() {
              hovers.enter(mark);
            },
            leave() {
              hovers.leave();
            },
          }),
        ),
      );
    },
  };
}
