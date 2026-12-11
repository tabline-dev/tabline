import { describe, expect, it } from 'vitest';
import { shellOutputPathsOf } from '../src/hooks/shell-output-paths.ts';

const home = '/home/user';

describe('paths a shell command names as its output', () => {
  it('takes redirect targets, tee operands and the target of cp, mv and install', () => {
    expect(
      shellOutputPathsOf('echo a > a.txt 2>&1 && ls | tee -a b.txt; mv x.md docs/y.md', home),
    ).toEqual(['a.txt', 'b.txt', 'docs/y.md', 'docs/y.md/x.md']);
  });

  it('takes the output option only of programs known to write it', () => {
    expect(
      shellOutputPathsOf(
        'grep -o pattern notes.txt; ps -o pid; sort -o x; curl -s -o page.html https://a.b; gcc -o app main.c; pandoc --output=doc.pdf in.md; wget -O got.zip https://a.b',
        home,
      ),
    ).toEqual(['page.html', 'app', 'doc.pdf', 'got.zip']);
  });

  it('takes the folder cp, mv and install copy into with --target-directory', () => {
    expect(shellOutputPathsOf('cp --target-directory=/tmp/out a.svg b/c.svg', home)).toEqual([
      '/tmp/out',
      '/tmp/out/a.svg',
      '/tmp/out/c.svg',
    ]);
    expect(shellOutputPathsOf('mv --target-directory /tmp/out a.svg', home)).toEqual([
      '/tmp/out',
      '/tmp/out/a.svg',
    ]);
  });

  it('expands a leading tilde to the home folder', () => {
    expect(shellOutputPathsOf('echo hi > ~/notes.txt && cp a.svg ~', home)).toEqual([
      '/home/user/notes.txt',
      '/home/user',
      '/home/user/a.svg',
    ]);
  });
});
