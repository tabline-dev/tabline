import { describe, expect, it, vi } from 'vitest';
import {
  type CellLine,
  createReferenceLinkProvider,
  referenceLinksOn,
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
    ...[...text].map((chars) => ({ chars, width: 1 })),
    ...Array.from({ length: padding }, () => ({ chars: '', width: 1 })),
  ]);
}

const anything = () => true;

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
      ...[...'note 1'].map((chars) => ({ chars, width: 1 })),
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
    const line = lineOf([
      ...[...'step'].map((chars) => ({ chars, width: 1 })),
      { chars: '', width: 1 },
      { chars: '4', width: 1 },
    ]);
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
