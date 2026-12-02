import { describe, expect, it } from 'vitest';
import { focusContextOf, shortcutOf } from '../src/workbench/shortcuts.ts';

const plain = { key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

describe('shortcutOf', () => {
  it('opens the palette with Ctrl+K and Cmd+K', () => {
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', ctrlKey: true })).toEqual({
      kind: 'palette',
    });
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', metaKey: true })).toEqual({
      kind: 'palette',
    });
  });

  it('toggles the sidebar with Ctrl+B and Cmd+B', () => {
    expect(shortcutOf({ ...plain, key: 'b', code: 'KeyB', ctrlKey: true })).toEqual({
      kind: 'toggle-sidebar',
    });
    expect(shortcutOf({ ...plain, key: 'B', code: 'KeyB', metaKey: true })).toEqual({
      kind: 'toggle-sidebar',
    });
  });

  it('recognises Ctrl+K by its physical key when the layout types another letter', () => {
    expect(shortcutOf({ ...plain, key: 'л', code: 'KeyK', ctrlKey: true })).toEqual({
      kind: 'palette',
    });
  });

  it('follows the typed letter for Ctrl shortcuts on a Latin layout', () => {
    expect(shortcutOf({ ...plain, key: 'x', code: 'KeyB', ctrlKey: true })).toBeNull();
  });

  it('activates tabs one to nine with Alt and a digit, counting from zero', () => {
    expect(shortcutOf({ ...plain, key: '1', code: 'Digit1', altKey: true })).toEqual({
      kind: 'tab',
      index: 0,
    });
    expect(shortcutOf({ ...plain, key: '9', code: 'Digit9', altKey: true })).toEqual({
      kind: 'tab',
      index: 8,
    });
  });

  it('ignores Alt+0', () => {
    expect(shortcutOf({ ...plain, key: '0', code: 'Digit0', altKey: true })).toBeNull();
  });

  it('closes the tab with Alt+W and opens the next waiting card with Alt+N', () => {
    expect(shortcutOf({ ...plain, key: 'w', code: 'KeyW', altKey: true })).toEqual({
      kind: 'close-tab',
    });
    expect(shortcutOf({ ...plain, key: 'n', code: 'KeyN', altKey: true })).toEqual({
      kind: 'next-waiting',
    });
  });

  it('reads Alt shortcuts from the physical key so macOS Option characters still match', () => {
    expect(shortcutOf({ ...plain, key: '∑', code: 'KeyW', altKey: true })).toEqual({
      kind: 'close-tab',
    });
    expect(shortcutOf({ ...plain, key: '¡', code: 'Digit1', altKey: true })).toEqual({
      kind: 'tab',
      index: 0,
    });
  });

  it('leaves keys without the exact modifiers to the page and the terminal', () => {
    expect(shortcutOf({ ...plain, key: 'w', code: 'KeyW' })).toBeNull();
    expect(shortcutOf({ ...plain, key: 'c', code: 'KeyC', ctrlKey: true })).toBeNull();
    expect(
      shortcutOf({ ...plain, key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true }),
    ).toBeNull();
    expect(
      shortcutOf({ ...plain, key: 'k', code: 'KeyK', ctrlKey: true, altKey: true }),
    ).toBeNull();
    expect(
      shortcutOf({ ...plain, key: 'w', code: 'KeyW', altKey: true, ctrlKey: true }),
    ).toBeNull();
    expect(
      shortcutOf({ ...plain, key: 'W', code: 'KeyW', altKey: true, shiftKey: true }),
    ).toBeNull();
  });

  it('leaves Ctrl+K and Ctrl+B to the terminal while it has focus but keeps the Alt shortcuts', () => {
    expect(shortcutOf({ ...plain, key: 'b', code: 'KeyB', ctrlKey: true }, 'terminal')).toBeNull();
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', metaKey: true }, 'terminal')).toBeNull();
    expect(shortcutOf({ ...plain, key: 'w', code: 'KeyW', altKey: true }, 'terminal')).toEqual({
      kind: 'close-tab',
    });
  });

  it('ignores the Alt shortcuts while a text field has focus but keeps Ctrl+K and Ctrl+B', () => {
    expect(shortcutOf({ ...plain, key: 'n', code: 'KeyN', altKey: true }, 'text-field')).toBeNull();
    expect(
      shortcutOf({ ...plain, key: '1', code: 'Digit1', altKey: true }, 'text-field'),
    ).toBeNull();
    expect(shortcutOf({ ...plain, key: 'b', code: 'KeyB', ctrlKey: true }, 'text-field')).toEqual({
      kind: 'toggle-sidebar',
    });
  });
});

describe('shortcutOf with dead keys', () => {
  it('leaves a dead key to the terminal so a macOS accent is not left half typed', () => {
    expect(
      shortcutOf({ ...plain, key: 'Dead', code: 'KeyN', altKey: true }, 'terminal'),
    ).toBeNull();
  });

  it('still opens the next waiting card from a dead key outside the terminal', () => {
    expect(shortcutOf({ ...plain, key: 'Dead', code: 'KeyN', altKey: true })).toEqual({
      kind: 'next-waiting',
    });
  });
});

describe('focusContextOf', () => {
  const element = (html: string): Element => {
    const host = document.createElement('div');
    host.innerHTML = html;
    const found = host.querySelector('[data-focused]');
    if (found === null) throw new Error('nothing marked as focused');
    return found;
  };

  it('treats inputs, text areas, selects and editable content as text fields', () => {
    expect(focusContextOf(element('<input data-focused>'))).toBe('text-field');
    expect(focusContextOf(element('<textarea data-focused></textarea>'))).toBe('text-field');
    expect(focusContextOf(element('<select data-focused></select>'))).toBe('text-field');
    expect(focusContextOf(element('<div contenteditable="true"><b data-focused>x</b></div>'))).toBe(
      'text-field',
    );
  });

  it('treats the terminal input as the terminal, not as a text field', () => {
    expect(
      focusContextOf(element('<div class="xterm"><textarea data-focused></textarea></div>')),
    ).toBe('terminal');
  });

  it('treats buttons, the page and nothing as other', () => {
    expect(focusContextOf(element('<button data-focused>go</button>'))).toBe('other');
    expect(focusContextOf(null)).toBe('other');
  });
});
