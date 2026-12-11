import { describe, expect, it } from 'vitest';
import { terminalAppearanceOf, trackerFontFamily } from '../src/terminal-appearance.ts';
import { recordedSystemTheme } from './system-terminal-theme.ts';

describe('terminalAppearanceOf', () => {
  it('gives the terminal the colours, font and cursor of the system terminal', () => {
    expect(terminalAppearanceOf('system', recordedSystemTheme, 'medium')).toEqual({
      theme: {
        foreground: '#ffffff',
        background: '#300a24',
        cursor: '#ffffff',
        cursorAccent: '#300a24',
        black: '#171421',
        red: '#c01c28',
        green: '#26a269',
        yellow: '#a2734c',
        blue: '#12488b',
        magenta: '#a347ba',
        cyan: '#2aa1b3',
        white: '#d0cfcc',
        brightBlack: '#5e5c64',
        brightRed: '#f66151',
        brightGreen: '#33da7a',
        brightYellow: '#e9ad0c',
        brightBlue: '#2a7bde',
        brightMagenta: '#c061cb',
        brightCyan: '#33c7de',
        brightWhite: '#ffffff',
      },
      fontFamily: '"Ubuntu Sans Mono", monospace',
      fontSize: 17,
      cursorStyle: 'block',
      cursorBlink: true,
    });
  });

  it('uses the cursor colours the profile sets', () => {
    const theme = {
      ...recordedSystemTheme,
      cursor: { foreground: '#000000', background: '#ff0000' },
    };
    expect(terminalAppearanceOf('system', theme, 'medium').theme).toMatchObject({
      cursor: '#ff0000',
      cursorAccent: '#000000',
    });
  });

  it.each([
    ['block', 'block'],
    ['ibeam', 'bar'],
    ['underline', 'underline'],
  ] as const)('draws a %s cursor as an xterm %s cursor', (shape, style) => {
    const theme = { ...recordedSystemTheme, cursorShape: shape };
    expect(terminalAppearanceOf('system', theme, 'medium').cursorStyle).toBe(style);
  });

  it('keeps quotes and backslashes of the font family out of the CSS font string', () => {
    const theme = { ...recordedSystemTheme, font: { family: 'Odd "Mono\\', points: 12 } };
    expect(terminalAppearanceOf('system', theme, 'medium').fontFamily).toBe(
      '"Odd Mono", monospace',
    );
  });

  it('follows the text size when the system terminal font is unknown', () => {
    const theme = { ...recordedSystemTheme, font: null };
    expect(terminalAppearanceOf('system', theme, 'large')).toMatchObject({
      fontFamily: trackerFontFamily,
      fontSize: 15,
    });
  });

  it('keeps the Tabline look when it is chosen, following the text size', () => {
    expect(terminalAppearanceOf('tracker', recordedSystemTheme, 'large')).toEqual({
      theme: {},
      fontFamily: trackerFontFamily,
      fontSize: 15,
      cursorStyle: 'block',
      cursorBlink: true,
    });
  });

  it('falls back to the Tabline look while the system terminal is unknown or missing', () => {
    const tracker = terminalAppearanceOf('tracker', null, 'medium');
    expect(terminalAppearanceOf('system', null, 'medium')).toEqual(tracker);
    expect(terminalAppearanceOf('system', { source: 'none' }, 'medium')).toEqual(tracker);
  });
});
