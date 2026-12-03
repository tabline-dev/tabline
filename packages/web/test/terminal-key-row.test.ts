import { describe, expect, it } from 'vitest';
import { controlledInput, isControllable, keyRowInput } from '../src/terminal-key-row.ts';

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
    expect(controlledInput('c')).toEqual({ data: '\u0003', keptAway: null });
    expect(controlledInput('D')).toEqual({ data: '\u0004', keptAway: null });
    expect(controlledInput('m')).toEqual({ data: '\r', keptAway: null });
  });

  it('turns the punctuation a terminal knows into control characters', () => {
    expect(controlledInput('[')).toEqual({ data: '\u001b', keptAway: null });
    expect(controlledInput(']')).toEqual({ data: '\u001d', keptAway: null });
    expect(controlledInput(' ')).toEqual({ data: '\u0000', keptAway: null });
    expect(controlledInput('?')).toEqual({ data: '\u007f', keptAway: null });
  });

  it('keeps Ctrl+Z, Ctrl+Backslash and Ctrl+4 away like the keyboard shortcuts', () => {
    expect(controlledInput('z')).toEqual({ data: '', keptAway: 'Ctrl+Z' });
    expect(controlledInput('\\')).toEqual({ data: '', keptAway: 'Ctrl+\\' });
    expect(controlledInput('4')).toEqual({ data: '', keptAway: 'Ctrl+4' });
  });

  it('sends a character without a control form unchanged', () => {
    expect(controlledInput('é')).toEqual({ data: 'é', keptAway: null });
  });

  it('applies Ctrl to the first character of a longer input only', () => {
    expect(controlledInput('hello')).toEqual({ data: '\bello', keptAway: null });
    expect(controlledInput('\u001b[A')).toEqual({ data: '\u001b[A', keptAway: null });
  });

  it('keeps a suspending first character away and still sends the rest', () => {
    expect(controlledInput('zap')).toEqual({ data: 'ap', keptAway: 'Ctrl+Z' });
  });
});

describe('isControllable', () => {
  it('takes what a person types, one character or several', () => {
    expect(isControllable('c')).toBe(true);
    expect(isControllable('cd')).toBe(true);
    expect(isControllable('é')).toBe(true);
  });

  it('leaves alone what the terminal sends by itself, which starts with Escape', () => {
    expect(isControllable('\u001b[I')).toBe(false);
    expect(isControllable('\u001b[O')).toBe(false);
    expect(isControllable('\u001b[12;5R')).toBe(false);
    expect(isControllable('\u001b]11;rgb:0000/0000/0000\u001b\\')).toBe(false);
  });

  it('takes nothing from empty input', () => {
    expect(isControllable('')).toBe(false);
  });
});
