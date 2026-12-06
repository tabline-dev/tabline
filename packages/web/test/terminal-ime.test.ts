import { describe, expect, it } from 'vitest';
import { keystrokesBetween } from '../src/terminal-ime.ts';

const erase = '\u007f';

describe('keystrokesBetween', () => {
  it('types what was added at the end', () => {
    expect(keystrokesBetween('на ', 'на т')).toEqual(['т']);
  });

  it('sends nothing when the text did not change', () => {
    expect(keystrokesBetween('текст', 'текст')).toEqual([]);
  });

  it('erases what was removed from the end, one key per character', () => {
    expect(keystrokesBetween('текст ', 'текс')).toEqual([erase, erase]);
  });

  it('erases back to where a replaced word differs, then types the rest of the new word', () => {
    expect(keystrokesBetween('я печатпю', 'я печатаю')).toEqual([erase, erase, 'аю']);
  });

  it('turns a space before a comma into the comma and a space', () => {
    expect(keystrokesBetween('текст ', 'текст, ')).toEqual([erase, ', ']);
  });

  it('counts a character outside the basic plane as one key to erase', () => {
    expect(keystrokesBetween('ok 👍', 'ok ')).toEqual([erase]);
  });

  it('never splits a character outside the basic plane when two of them share a half', () => {
    expect(keystrokesBetween('👍', '👎')).toEqual([erase, '👎']);
  });

  it('sends a typed line break as Enter', () => {
    expect(keystrokesBetween('ls', 'ls\n')).toEqual(['\r']);
  });
});
