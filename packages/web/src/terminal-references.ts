import type { IBufferRange, ILink, ILinkProvider } from '@xterm/xterm';
import {
  type Reference,
  type ReferenceExists,
  type ReferenceLinks,
  referenceSegments,
} from './workbench/references.ts';

export interface CellLine {
  readonly length: number;
  getCell(x: number): { getChars(): string; getWidth(): number } | undefined;
}

export interface ReferenceLink {
  readonly range: IBufferRange;
  readonly text: string;
  readonly reference: Reference;
}

export interface PlacedText {
  readonly text: string;
  readonly firstColumns: readonly number[];
  readonly lastColumns: readonly number[];
}

export function placedTextOf(line: CellLine): PlacedText {
  let text = '';
  const firstColumns: number[] = [];
  const lastColumns: number[] = [];
  for (let column = 0; column < line.length; column += 1) {
    const cell = line.getCell(column);
    const width = cell?.getWidth() ?? 1;
    if (cell === undefined || width === 0) continue;
    const chars = cell.getChars() === '' ? ' ' : cell.getChars();
    text += chars;
    for (let unit = 0; unit < chars.length; unit += 1) {
      firstColumns.push(column);
      lastColumns.push(column + width - 1);
    }
  }
  return { text, firstColumns, lastColumns };
}

export function referenceLinksOn(
  line: CellLine,
  y: number,
  exists: ReferenceExists,
): ReferenceLink[] {
  const { text, firstColumns, lastColumns } = placedTextOf(line);
  const links: ReferenceLink[] = [];
  let offset = 0;
  for (const segment of referenceSegments(text, exists)) {
    const start = offset;
    offset += segment.text.length;
    if (segment.reference === null) continue;
    const first = firstColumns[start];
    const last = lastColumns[offset - 1];
    if (first === undefined || last === undefined) continue;
    links.push({
      range: { start: { x: first + 1, y }, end: { x: last + 1, y } },
      text: segment.text,
      reference: segment.reference,
    });
  }
  return links;
}

export interface CellSpan {
  readonly row: number;
  readonly firstColumn: number;
  readonly lastColumn: number;
}

export interface ReferenceMark extends CellSpan {
  readonly reference: Reference;
}

export function visibleReferenceMarks(
  lineAt: (index: number) => CellLine | undefined,
  viewportY: number,
  rows: number,
  exists: ReferenceExists,
): ReferenceMark[] {
  const marks: ReferenceMark[] = [];
  for (let row = 0; row < rows; row += 1) {
    const line = lineAt(viewportY + row);
    if (line === undefined) continue;
    for (const { range, reference } of referenceLinksOn(line, row + 1, exists)) {
      marks.push({ row, firstColumn: range.start.x - 1, lastColumn: range.end.x - 1, reference });
    }
  }
  return marks;
}

export function referenceMarkAt<Mark extends CellSpan>(
  marks: readonly Mark[],
  column: number,
  row: number,
): Mark | undefined {
  return marks.find(
    (mark) => mark.row === row && column >= mark.firstColumn && column <= mark.lastColumn,
  );
}

export interface ReferenceHovers {
  readonly enter: (reference: Reference, range: IBufferRange) => void;
  readonly leave: () => void;
}

export function createReferenceLinkProvider(
  lineAt: (y: number) => CellLine | undefined,
  currentLinks: () => ReferenceLinks | null,
  hovers?: ReferenceHovers,
): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const links = currentLinks();
      const line = lineAt(y);
      if (links === null || line === undefined) {
        callback(undefined);
        return;
      }
      const found = referenceLinksOn(line, y, links.exists);
      if (found.length === 0) {
        callback(undefined);
        return;
      }
      callback(
        found.map(
          ({ range, text, reference }): ILink => ({
            range,
            text,
            decorations: { underline: true, pointerCursor: true },
            activate() {
              hovers?.leave();
              currentLinks()?.follow(reference);
            },
            hover() {
              hovers?.enter(reference, range);
            },
            leave() {
              hovers?.leave();
            },
          }),
        ),
      );
    },
  };
}

export interface CellGeometry {
  readonly screenLeft: number;
  readonly screenTop: number;
  readonly offsetLeft: number;
  readonly offsetTop: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
}

export interface PlacedReferenceMark {
  readonly key: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function placedReferenceMarksOf(
  marks: readonly CellSpan[],
  cells: CellGeometry,
): PlacedReferenceMark[] {
  return marks.map(({ row, firstColumn, lastColumn }) => ({
    key: `${String(row)}:${String(firstColumn)}`,
    left: cells.offsetLeft + firstColumn * cells.cellWidth,
    top: cells.offsetTop + row * cells.cellHeight,
    width: (lastColumn - firstColumn + 1) * cells.cellWidth,
    height: cells.cellHeight,
  }));
}

export function samePlacedMarks(
  shown: readonly PlacedReferenceMark[],
  placed: readonly PlacedReferenceMark[],
): boolean {
  return (
    shown.length === placed.length &&
    shown.every((mark, index) => {
      const other = placed[index];
      return (
        other !== undefined &&
        mark.key === other.key &&
        mark.left === other.left &&
        mark.top === other.top &&
        mark.width === other.width &&
        mark.height === other.height
      );
    })
  );
}

export function cellAt(
  cells: CellGeometry,
  x: number,
  y: number,
): { readonly column: number; readonly row: number } {
  return {
    column: Math.floor((x - cells.screenLeft) / cells.cellWidth),
    row: Math.floor((y - cells.screenTop) / cells.cellHeight),
  };
}
