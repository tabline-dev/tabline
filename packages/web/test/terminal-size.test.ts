import { describe, expect, it } from 'vitest';
import { clampSize, sameSize } from '../src/terminal-size.ts';

describe('clampSize', () => {
  it('keeps a size inside the server bounds', () => {
    expect(clampSize({ cols: 80, rows: 24 })).toEqual({ cols: 80, rows: 24 });
  });

  it('raises a collapsed size to 2 by 2', () => {
    expect(clampSize({ cols: 0, rows: 1 })).toEqual({ cols: 2, rows: 2 });
  });

  it('lowers a huge size to 500 by 200', () => {
    expect(clampSize({ cols: 900, rows: 400 })).toEqual({ cols: 500, rows: 200 });
  });

  it('turns a non-finite size into the minimum', () => {
    expect(clampSize({ cols: Number.NaN, rows: Number.POSITIVE_INFINITY })).toEqual({
      cols: 2,
      rows: 2,
    });
  });
});

describe('sameSize', () => {
  it('is false when nothing was sent yet', () => {
    expect(sameSize(null, { cols: 80, rows: 24 })).toBe(false);
  });

  it('compares columns and rows', () => {
    expect(sameSize({ cols: 80, rows: 24 }, { cols: 80, rows: 24 })).toBe(true);
    expect(sameSize({ cols: 80, rows: 24 }, { cols: 80, rows: 25 })).toBe(false);
  });
});
