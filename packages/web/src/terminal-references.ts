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

interface PlacedText {
  readonly text: string;
  readonly firstColumns: readonly number[];
  readonly lastColumns: readonly number[];
}

function placedTextOf(line: CellLine): PlacedText {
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

export function createReferenceLinkProvider(
  lineAt: (y: number) => CellLine | undefined,
  currentLinks: () => ReferenceLinks | null,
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
              currentLinks()?.follow(reference);
            },
          }),
        ),
      );
    },
  };
}
