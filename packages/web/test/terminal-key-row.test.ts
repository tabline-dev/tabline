import { describe, expect, it } from 'vitest';
import { controlledInput, keyRowInput } from '../src/terminal-key-row.ts';

const plainCursor = { control: false, applicationCursor: false };

describe('keyRowInput', () => {
  it('sends Escape and Tab as their control characters', () => {
    expect(keyRowInput('escape', plainCursor)).toBe('\u001b');
    expect(keyRowInput('tab', plainCursor)).toBe('\t');
  });

  it('sends the arrows as cursor sequences', () => {
    expect(keyRowInput('up', plainCursor)).toBe('\u001b[A');
    expect(keyRowInput('down', plainCursor)).toBe('\u001b[B');
    expect(keyRowInput('right', plainCursor)).toBe('\u001b[C');
    expect(keyRowInput('left', plainCursor)).toBe('\u001b[D');
  });

  it('sends the arrows in application mode when the app asked for it', () => {
    expect(keyRowInput('up', { control: false, applicationCursor: true })).toBe('\u001bOA');
    expect(keyRowInput('left', { control: false, applicationCursor: true })).toBe('\u001bOD');
  });

  it('adds the Ctrl modifier to an arrow while Ctrl is on', () => {
    expect(keyRowInput('left', { control: true, applicationCursor: false })).toBe('\u001b[1;5D');
    expect(keyRowInput('up', { control: true, applicationCursor: true })).toBe('\u001b[1;5A');
  });

  it('leaves Escape and Tab as they are while Ctrl is on', () => {
    expect(keyRowInput('escape', { control: true, applicationCursor: false })).toBe('\u001b');
    expect(keyRowInput('tab', { control: true, applicationCursor: false })).toBe('\t');
  });
});

describe('controlledInput', () => {
  it('turns a typed letter into its control character in either case', () => {
    expect(controlledInput('c')).toEqual({ kind: 'send', data: '\u0003' });
    expect(controlledInput('D')).toEqual({ kind: 'send', data: '\u0004' });
    expect(controlledInput('m')).toEqual({ kind: 'send', data: '\r' });
  });

  it('turns the punctuation a terminal knows into control characters', () => {
    expect(controlledInput('[')).toEqual({ kind: 'send', data: '\u001b' });
    expect(controlledInput(']')).toEqual({ kind: 'send', data: '\u001d' });
    expect(controlledInput(' ')).toEqual({ kind: 'send', data: '\u0000' });
    expect(controlledInput('?')).toEqual({ kind: 'send', data: '\u007f' });
  });

  it('keeps Ctrl+Z, Ctrl+Backslash and Ctrl+4 away like the keyboard shortcuts', () => {
    expect(controlledInput('z')).toEqual({ kind: 'kept-away', key: 'Ctrl+Z' });
    expect(controlledInput('\\')).toEqual({ kind: 'kept-away', key: 'Ctrl+\\' });
    expect(controlledInput('4')).toEqual({ kind: 'kept-away', key: 'Ctrl+4' });
  });

  it('sends anything else unchanged', () => {
    expect(controlledInput('é')).toEqual({ kind: 'send', data: 'é' });
    expect(controlledInput('hello')).toEqual({ kind: 'send', data: 'hello' });
    expect(controlledInput('\u001b[A')).toEqual({ kind: 'send', data: '\u001b[A' });
  });
});
