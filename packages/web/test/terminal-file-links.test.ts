import { describe, expect, it } from 'vitest';
import { visibleFileMarks } from '../src/terminal-file-links.ts';
import type { CellLine } from '../src/terminal-references.ts';
import { fileFinderOf, type LinkedFile } from '../src/workbench/file-links.ts';

function fileAt(id: number, dir: string, name: string, exists = true): LinkedFile {
  const folder = dir.startsWith('/') ? dir : ['/work/site', dir].filter(Boolean).join('/');
  return { id, name, dir, path: `${folder}/${name}`, size: exists ? 10 : null, exists };
}

const files = [
  fileAt(1, '/work/other/docs', 'README.md'),
  fileAt(2, '', 'README.md'),
  fileAt(3, 'docs', 'plan.md'),
  fileAt(4, 'docs', 'gone.md', false),
  fileAt(5, '/work/other/docs', 'отчёт.docx'),
  fileAt(6, 'bin', 'report'),
];
const find = fileFinderOf(files);

function lineOf(text: string): CellLine {
  const cells = Array.from(text.padEnd(60));
  return {
    length: cells.length,
    getCell: (x) => {
      const chars = cells[x];
      return chars === undefined ? undefined : { getChars: () => chars, getWidth: () => 1 };
    },
  };
}

function linked(...rows: string[]): [number, number, string][] {
  const marks = visibleFileMarks(
    (index) => (rows[index] === undefined ? undefined : lineOf(rows[index])),
    0,
    rows.length,
    find,
  );
  return marks.map(({ row, firstColumn, lastColumn, file }) => [
    file.id,
    row,
    (rows[row] ?? '').slice(firstColumn, lastColumn + 1),
  ]);
}

describe('fileFinderOf', () => {
  it('finds a file by its full path, its path in the session folder and the end of its path', () => {
    expect(find('/work/site/docs/plan.md')?.id).toBe(3);
    expect(find('docs/plan.md')?.id).toBe(3);
    expect(find('./docs/plan.md')?.id).toBe(3);
    expect(find('~/other/docs/README.md')?.id).toBe(1);
    expect(find('plan.md')?.id).toBe(3);
  });

  it('prefers the file in the session folder to a newer namesake elsewhere', () => {
    expect(find('README.md')?.id).toBe(2);
  });

  it('finds nothing for a deleted file, another folder, a partial name or a bare word', () => {
    expect(find('docs/gone.md')).toBeNull();
    expect(find('/elsewhere/docs/plan.md')).toBeNull();
    expect(find('an.md')).toBeNull();
    expect(find('report')).toBeNull();
    expect(find('bin/report')?.id).toBe(6);
  });
});

describe('visibleFileMarks', () => {
  it('marks a path without the punctuation and line number around it', () => {
    expect(linked('Changed (docs/plan.md:12), then «отчёт.docx».')).toEqual([
      [3, 0, 'docs/plan.md'],
      [5, 0, 'отчёт.docx'],
    ]);
  });

  it('leaves web addresses and unknown files alone', () => {
    expect(linked('https://example.com/docs/plan.md and docs/unknown.md')).toEqual([]);
  });

  it('leaves the end of a web address broken over two rows alone', () => {
    expect(linked('see https://example.com/docs/', 'plan.md')).toEqual([]);
  });

  it('joins a path broken over several rows into one file', () => {
    expect(linked('  Written to /work/si', '  te/docs/', '  plan.md, done')).toEqual([
      [3, 0, '/work/si'],
      [3, 1, 'te/docs/'],
      [3, 2, 'plan.md'],
    ]);
  });

  it('marks each row once when the rest of a broken path would also name the file', () => {
    expect(linked('/work/site/', 'docs/', 'plan.md')).toEqual([
      [3, 0, '/work/site/'],
      [3, 1, 'docs/'],
      [3, 2, 'plan.md'],
    ]);
  });

  it('takes the broken path over a namesake of its last part', () => {
    expect(linked('see /work/other/docs/', 'README.md')).toEqual([
      [1, 0, '/work/other/docs/'],
      [1, 1, 'README.md'],
    ]);
  });

  it('counts rows from the top of the screen and sees a path that began above it', () => {
    const rows = ['old', 'docs/', 'plan.md'];
    const marks = visibleFileMarks((index) => lineOf(rows[index] ?? ''), 2, 1, find);
    expect(marks.map(({ row, file }) => [row, file.id])).toEqual([[0, 3]]);
  });
});
