import { describe, expect, it } from 'vitest';
import { fuzzyRank, fuzzyScore } from '../src/workbench/fuzzy.ts';

describe('fuzzyScore', () => {
  it('matches everything with score zero for an empty query', () => {
    expect(fuzzyScore('', 'anything')).toBe(0);
    expect(fuzzyScore('', '')).toBe(0);
  });

  it('returns null when a character is missing', () => {
    expect(fuzzyScore('xyz', 'board')).toBeNull();
  });

  it('requires the characters to appear in order', () => {
    expect(fuzzyScore('ba', 'ab')).toBeNull();
    expect(fuzzyScore('ab', 'a-b')).not.toBeNull();
  });

  it('ignores case in both query and text', () => {
    expect(fuzzyScore('BOARD', 'board')).toBe(fuzzyScore('board', 'BOARD'));
    expect(fuzzyScore('board', 'Board')).not.toBeNull();
  });

  it('scores a contiguous match above a scattered one', () => {
    const contiguous = fuzzyScore('abc', 'abcxx');
    const scattered = fuzzyScore('abc', 'axbxc');
    expect(contiguous).toBeGreaterThan(scattered ?? Number.POSITIVE_INFINITY);
  });

  it('scores a word-start match above a mid-word match', () => {
    const wordStart = fuzzyScore('b', 'a board');
    const midWord = fuzzyScore('b', 'ab');
    expect(wordStart).toBeGreaterThan(midWord ?? Number.POSITIVE_INFINITY);
  });

  it('scores an earlier first match above a later one', () => {
    const early = fuzzyScore('z', 'azzz');
    const late = fuzzyScore('z', 'aaaz');
    expect(early).toBeGreaterThan(late ?? Number.POSITIVE_INFINITY);
  });
});

describe('fuzzyScore alignment', () => {
  it('finds the contiguous run even when the first letter also appears earlier', () => {
    const attached = fuzzyScore('term', 'attach terminal');
    const greedyScore = 9;
    expect(attached).toBeGreaterThanOrEqual(greedyScore);
    expect(fuzzyScore('term', 'terminal')).toBeGreaterThan(attached ?? Number.POSITIVE_INFINITY);
  });

  it('ranks an exact word late in the text above scattered word-initial letters', () => {
    const exactWord = fuzzyScore('fix', 'Update the fix');
    const scattered = fuzzyScore('fix', 'Fox in xylophone');
    expect(exactWord).toBeGreaterThan(scattered ?? Number.POSITIVE_INFINITY);
  });

  it('treats non-ASCII letters as part of a word', () => {
    const wordStart = fuzzyScore('тест', 'Мой тест');
    const midWord = fuzzyScore('тест', 'мойтест');
    expect(wordStart).toBeGreaterThan(midWord ?? Number.POSITIVE_INFINITY);
  });
});

describe('fuzzyRank', () => {
  it('returns only matching items, best first', () => {
    const items = ['axbxc', 'nothing', 'abc'];
    expect(fuzzyRank('abc', items, (item) => item)).toEqual(['abc', 'axbxc']);
  });

  it('keeps the original order for equal scores', () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(fuzzyRank('', items, () => 'same').map((item) => item.id)).toEqual([1, 2, 3]);
  });

  it('ranks by the text the callback extracts', () => {
    const items = [{ title: 'fix board' }, { title: 'board' }];
    expect(fuzzyRank('board', items, (item) => item.title).map((item) => item.title)).toEqual([
      'board',
      'fix board',
    ]);
  });
});
