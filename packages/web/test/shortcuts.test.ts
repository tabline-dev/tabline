import { describe, expect, it } from 'vitest';
import { shortcutOf } from '../src/workbench/shortcuts.ts';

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
});
