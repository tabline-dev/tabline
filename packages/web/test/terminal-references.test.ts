import { describe, expect, it, vi } from 'vitest';
import {
  type CellLine,
  createReferenceLinkProvider,
  referenceLinksOn,
  referenceMarkAt,
  visibleReferenceMarks,
} from '../src/terminal-references.ts';
import type { Reference } from '../src/workbench/references.ts';

interface FakeCell {
  readonly chars: string;
  readonly width: number;
}

function lineOf(cells: readonly FakeCell[]): CellLine {
  return {
    length: cells.length,
    getCell: (x) => {
      const cell = cells[x];
      return cell === undefined
        ? undefined
        : { getChars: () => cell.chars, getWidth: () => cell.width };
    },
  };
}

function narrowLine(text: string, padding = 0): CellLine {
  return lineOf([
    ...cellsOf(text),
    ...Array.from({ length: padding }, () => ({ chars: '', width: 1 })),
  ]);
}

const anything = () => true;

function cellsOf(text: string): FakeCell[] {
  return Array.from(text, (chars) => ({ chars, width: 1 }));
}

describe('referenceLinksOn', () => {
  it('places a reference on the cells it covers, counting from 1 with an inclusive end', () => {
    expect(referenceLinksOn(narrowLine('see step 12 now', 5), 7, anything)).toEqual([
      {
        range: { start: { x: 5, y: 7 }, end: { x: 11, y: 7 } },
        text: 'step 12',
        reference: { kind: 'step', number: 12 },
      },
    ]);
  });

  it('gives each number of a list its own link', () => {
    const links = referenceLinksOn(narrowLine('пункты 2 и 3'), 1, anything);
    expect(links.map(({ text, range }) => [text, range.start.x, range.end.x])).toEqual([
      ['пункты 2', 1, 8],
      ['3', 12, 12],
    ]);
  });

  it('skips numbers with no such step or note', () => {
    const exists = ({ number }: Reference) => number === 3;
    expect(
      referenceLinksOn(narrowLine('steps 2 and 3'), 1, exists).map(({ text }) => text),
    ).toEqual(['3']);
  });

  it('accounts for wide characters before the reference', () => {
    const line = lineOf([
      { chars: '漢', width: 2 },
      { chars: '', width: 0 },
      { chars: ' ', width: 1 },
      ...cellsOf('note 1'),
    ]);
    expect(referenceLinksOn(line, 2, anything)).toEqual([
      {
        range: { start: { x: 4, y: 2 }, end: { x: 9, y: 2 } },
        text: 'note 1',
        reference: { kind: 'note', number: 1 },
      },
    ]);
  });

  it('reads empty cells as spaces', () => {
    const line = lineOf([...cellsOf('step'), { chars: '', width: 1 }, { chars: '4', width: 1 }]);
    expect(referenceLinksOn(line, 1, anything).map(({ text }) => text)).toEqual(['step 4']);
  });
});

describe('createReferenceLinkProvider', () => {
  it('offers underlined links that follow the reference when clicked', () => {
    const follow = vi.fn();
    const provider = createReferenceLinkProvider(
      (y) => (y === 3 ? narrowLine('done with note 2') : undefined),
      () => ({ exists: anything, follow }),
    );
    const callback = vi.fn();
    provider.provideLinks(3, callback);
    const links: unknown = callback.mock.calls[0]?.[0];
    if (!Array.isArray(links)) throw new Error('no links provided');
    expect(links).toHaveLength(1);
    const [link] = links as [
      { decorations: unknown; activate: (event: MouseEvent, text: string) => void },
    ];
    expect(link.decorations).toEqual({ underline: true, pointerCursor: true });
    link.activate(new MouseEvent('click'), 'note 2');
    expect(follow).toHaveBeenCalledWith({ kind: 'note', number: 2 });
  });

  it('offers no links when the terminal has no card or the line is missing', () => {
    const withoutCard = createReferenceLinkProvider(
      () => narrowLine('step 1'),
      () => null,
    );
    const noCard = vi.fn();
    withoutCard.provideLinks(1, noCard);
    expect(noCard).toHaveBeenCalledWith(undefined);
    const withoutLine = createReferenceLinkProvider(
      () => undefined,
      () => ({ exists: anything, follow: vi.fn() }),
    );
    const noLine = vi.fn();
    withoutLine.provideLinks(1, noLine);
    expect(noLine).toHaveBeenCalledWith(undefined);
  });

  it('tells when the pointer enters and leaves a link, with the reference under it', () => {
    const enter = vi.fn();
    const leave = vi.fn();
    const provider = createReferenceLinkProvider(
      () => narrowLine('step 5 of list Bugs is done'),
      () => ({ exists: anything, follow: vi.fn() }),
      { enter, leave },
    );
    let provided: unknown;
    provider.provideLinks(2, (links) => {
      provided = links;
    });
    const [link] = provided as [
      {
        range: unknown;
        hover: (event: MouseEvent, text: string) => void;
        leave: (event: MouseEvent, text: string) => void;
      },
    ];
    link.hover(new MouseEvent('mousemove'), 'step 5 of list Bugs');
    expect(enter).toHaveBeenCalledWith({ kind: 'step', number: 5, list: 'Bugs' }, link.range);
    link.leave(new MouseEvent('mouseleave'), 'step 5 of list Bugs');
    expect(leave).toHaveBeenCalledOnce();
  });

  it('offers no links on a line without references', () => {
    const provider = createReferenceLinkProvider(
      () => narrowLine('plain output'),
      () => ({ exists: anything, follow: vi.fn() }),
    );
    const callback = vi.fn();
    provider.provideLinks(1, callback);
    expect(callback).toHaveBeenCalledWith(undefined);
  });
});

describe('visibleReferenceMarks', () => {
  const buffer = new Map<number, CellLine>([
    [9, narrowLine('step 1 above the screen')],
    [10, narrowLine('Пункт 3 готов')],
    [11, narrowLine('plain output')],
    [12, narrowLine('  step 2 of list Ideas is done')],
    [14, narrowLine('note 4 below the screen')],
  ]);

  it('marks the references on the rows shown, counting rows and columns of the screen from 0', () => {
    expect(visibleReferenceMarks((index) => buffer.get(index), 10, 4, anything)).toEqual([
      { row: 0, firstColumn: 0, lastColumn: 6, reference: { kind: 'step', number: 3 } },
      {
        row: 2,
        firstColumn: 2,
        lastColumn: 21,
        reference: { kind: 'step', number: 2, list: 'Ideas' },
      },
    ]);
  });

  it('marks only the numbers that exist on the card', () => {
    const exists = ({ number }: Reference) => number === 2;
    expect(
      visibleReferenceMarks((index) => buffer.get(index), 10, 4, exists).map(({ row }) => row),
    ).toEqual([2]);
  });
});

describe('referenceMarkAt', () => {
  const marks = [
    { row: 0, firstColumn: 0, lastColumn: 6, reference: { kind: 'step', number: 3 } },
    { row: 2, firstColumn: 2, lastColumn: 8, reference: { kind: 'note', number: 1 } },
  ] as const;

  it('finds the mark that covers a cell', () => {
    expect(referenceMarkAt(marks, 6, 0)?.reference).toEqual({ kind: 'step', number: 3 });
    expect(referenceMarkAt(marks, 2, 2)?.reference).toEqual({ kind: 'note', number: 1 });
  });

  it('finds nothing beside a mark or on another row', () => {
    expect(referenceMarkAt(marks, 7, 0)).toBeUndefined();
    expect(referenceMarkAt(marks, 1, 2)).toBeUndefined();
    expect(referenceMarkAt(marks, 3, 1)).toBeUndefined();
  });
});
