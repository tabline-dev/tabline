import { describe, expect, it } from 'vitest';
import {
  parseTerminalLook,
  parseTextSize,
  parseTheme,
  terminalFontSizeOf,
  textSizePixels,
} from '../src/workbench/appearance.ts';

describe('parseTheme', () => {
  it.each(['system', 'light', 'dark'] as const)('reads the stored %s theme', (theme) => {
    expect(parseTheme(theme)).toBe(theme);
  });

  it.each([null, '', 'blue', 'Dark'])('follows the system for %j', (raw) => {
    expect(parseTheme(raw)).toBe('system');
  });
});

describe('parseTerminalLook', () => {
  it.each(['system', 'tracker'] as const)('reads the stored %s terminal look', (look) => {
    expect(parseTerminalLook(look)).toBe(look);
  });

  it.each([null, '', 'gnome'])('follows the system terminal for %j', (raw) => {
    expect(parseTerminalLook(raw)).toBe('system');
  });
});

describe('parseTextSize', () => {
  it.each(['small', 'medium', 'large'] as const)('reads the stored %s text size', (size) => {
    expect(parseTextSize(size)).toBe(size);
  });

  it.each([null, '', 'huge', '16'])('uses the medium size for %j', (raw) => {
    expect(parseTextSize(raw)).toBe('medium');
  });
});

describe('text sizes', () => {
  it('sets the base text to 14, 16 or 18 pixels', () => {
    expect(textSizePixels).toEqual({ small: 14, medium: 16, large: 18 });
  });

  it('scales the terminal font with the text size from 13 pixels at medium', () => {
    expect(terminalFontSizeOf('small')).toBe(11);
    expect(terminalFontSizeOf('medium')).toBe(13);
    expect(terminalFontSizeOf('large')).toBe(15);
  });
});
