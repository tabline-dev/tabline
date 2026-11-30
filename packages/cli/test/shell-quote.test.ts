import { describe, expect, it } from 'vitest';
import { shellQuote } from '../src/shell-quote.ts';

describe('shellQuote', () => {
  it('leaves plain words alone', () => {
    expect(shellQuote('/tmp/tmux-1000/work')).toBe('/tmp/tmux-1000/work');
  });

  it('wraps words with spaces in single quotes', () => {
    expect(shellQuote('my dir')).toBe("'my dir'");
  });

  it('escapes a single quote inside a word', () => {
    expect(shellQuote("it's")).toBe(String.raw`'it'\''s'`);
  });

  it('quotes the empty word', () => {
    expect(shellQuote('')).toBe("''");
  });
});
