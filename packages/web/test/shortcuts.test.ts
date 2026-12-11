import { describe, expect, it } from 'vitest';
import { focusContextOf, shortcutOf } from '../src/workbench/shortcuts.ts';

const plain = { key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

describe('shortcutOf', () => {
  it('opens the card picker with Ctrl+K and Cmd+K', () => {
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', ctrlKey: true })).toEqual({
      kind: 'card-picker',
    });
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', metaKey: true })).toEqual({
      kind: 'card-picker',
    });
  });

  it('leaves Ctrl+B and Cmd+B to the page', () => {
    expect(shortcutOf({ ...plain, key: 'b', code: 'KeyB', ctrlKey: true })).toBeNull();
    expect(shortcutOf({ ...plain, key: 'B', code: 'KeyB', metaKey: true })).toBeNull();
  });

  it('recognises Ctrl+K by its physical key when the layout types another letter', () => {
    expect(shortcutOf({ ...plain, key: 'л', code: 'KeyK', ctrlKey: true })).toEqual({
      kind: 'card-picker',
    });
  });

  it('follows the typed letter for Ctrl shortcuts on a Latin layout', () => {
    expect(shortcutOf({ ...plain, key: 'x', code: 'KeyK', ctrlKey: true })).toBeNull();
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

  it('shows or hides the Explorer with Alt+E, by its physical key', () => {
    expect(shortcutOf({ ...plain, key: 'e', code: 'KeyE', altKey: true })).toEqual({
      kind: 'toggle-explorer',
    });
    expect(shortcutOf({ ...plain, key: '´', code: 'KeyE', altKey: true }, 'terminal')).toEqual({
      kind: 'toggle-explorer',
    });
  });

  it('opens the session settings of the tab with Alt+comma', () => {
    expect(shortcutOf({ ...plain, key: ',', code: 'Comma', altKey: true })).toEqual({
      kind: 'session-settings',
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

  it('leaves Ctrl+K and Cmd+K to the terminal while it has focus but keeps the Alt shortcuts', () => {
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', ctrlKey: true }, 'terminal')).toBeNull();
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', metaKey: true }, 'terminal')).toBeNull();
    expect(shortcutOf({ ...plain, key: 'w', code: 'KeyW', altKey: true }, 'terminal')).toEqual({
      kind: 'close-tab',
    });
  });

  it('ignores the Alt shortcuts while a text field has focus but keeps Ctrl+K', () => {
    expect(shortcutOf({ ...plain, key: 'n', code: 'KeyN', altKey: true }, 'text-field')).toBeNull();
    expect(
      shortcutOf({ ...plain, key: '1', code: 'Digit1', altKey: true }, 'text-field'),
    ).toBeNull();
    expect(shortcutOf({ ...plain, key: 'k', code: 'KeyK', ctrlKey: true }, 'text-field')).toEqual({
      kind: 'card-picker',
    });
  });
});

describe('shortcutOf for moving tabs', () => {
  const arrow = (code: string) => ({ ...plain, key: code, code, altKey: true, shiftKey: true });

  it('moves the active tab left and right with Alt+Shift and an arrow', () => {
    expect(shortcutOf(arrow('ArrowLeft'))).toEqual({ kind: 'move-tab', offset: -1 });
    expect(shortcutOf(arrow('ArrowRight'))).toEqual({ kind: 'move-tab', offset: 1 });
  });

  it('takes Alt+Shift and an arrow from the terminal but not from a text field', () => {
    expect(shortcutOf(arrow('ArrowLeft'), 'terminal')).toEqual({ kind: 'move-tab', offset: -1 });
    expect(shortcutOf(arrow('ArrowRight'), 'text-field')).toBeNull();
  });

  it('leaves the arrows without exactly Alt and Shift to the page', () => {
    expect(shortcutOf({ ...arrow('ArrowLeft'), shiftKey: false })).toBeNull();
    expect(shortcutOf({ ...arrow('ArrowLeft'), ctrlKey: true })).toBeNull();
    expect(shortcutOf(arrow('ArrowUp'))).toBeNull();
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
