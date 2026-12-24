import { describe, expect, it } from 'vitest';
import { fileFinderOf, fileTextSegments, type LinkedFile } from '../src/workbench/file-links.ts';

function fileAt(id: number, dir: string, name: string): LinkedFile {
  return { id, name, dir, path: `/work/site/${dir}/${name}`, size: 10, exists: true };
}

const find = fileFinderOf([fileAt(1, 'docs', 'plan.md'), fileAt(2, 'design', 'form.png')]);

function shown(text: string): [string, number | null][] {
  return fileTextSegments(text, find).map(({ text: part, file }) => [part, file?.id ?? null]);
}

describe('fileTextSegments', () => {
  it('cuts known files out of prose and leaves trailing punctuation and positions as text', () => {
    expect(shown('Look at docs/plan.md, then approve design/form.png.')).toEqual([
      ['Look at ', null],
      ['docs/plan.md', 1],
      [', then approve ', null],
      ['design/form.png', 2],
      ['.', null],
    ]);
  });

  it('links a file in backticks or after @ and keeps the marks outside the link', () => {
    expect(shown('See `docs/plan.md` or @design/form.png:12')).toEqual([
      ['See `', null],
      ['docs/plan.md', 1],
      ['` or @', null],
      ['design/form.png', 2],
      [':12', null],
    ]);
  });

  it('returns the whole text as one piece when it names no known file', () => {
    expect(shown('Which notes.md should I read?')).toEqual([
      ['Which notes.md should I read?', null],
    ]);
  });
});
