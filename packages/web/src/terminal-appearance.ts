import type { ITheme } from '@xterm/xterm';
import type { GnomeTerminalTheme, SystemTerminalTheme } from './api/client.ts';
import { type TerminalLook, type TextSize, terminalFontSizeOf } from './workbench/appearance.ts';

export interface TerminalAppearance {
  readonly theme: ITheme;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly cursorStyle: 'block' | 'bar' | 'underline';
  readonly cursorBlink: boolean;
}

export const trackerFontFamily = 'courier-new, courier, monospace';

const pixelsPerPoint = 4 / 3;

const ansiColorNames = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;

const cursorStyleOfShape: Readonly<
  Record<GnomeTerminalTheme['cursorShape'], TerminalAppearance['cursorStyle']>
> = {
  block: 'block',
  ibeam: 'bar',
  underline: 'underline',
};

export function terminalAppearanceOf(
  look: TerminalLook,
  system: SystemTerminalTheme | null,
  textSize: TextSize,
): TerminalAppearance {
  if (look === 'tracker' || system === null || system.source === 'none') {
    return trackerAppearance(textSize);
  }
  return systemAppearance(system, textSize);
}

function trackerAppearance(textSize: TextSize): TerminalAppearance {
  return {
    theme: {},
    fontFamily: trackerFontFamily,
    fontSize: terminalFontSizeOf(textSize),
    cursorStyle: 'block',
    cursorBlink: true,
  };
}

function systemAppearance(system: GnomeTerminalTheme, textSize: TextSize): TerminalAppearance {
  const ansiColors = Object.fromEntries(
    ansiColorNames.map((name, index) => [name, system.palette[index]]),
  );
  return {
    theme: {
      foreground: system.foreground,
      background: system.background,
      cursor: system.cursor?.background ?? system.foreground,
      cursorAccent: system.cursor?.foreground ?? system.background,
      ...ansiColors,
    },
    fontFamily:
      system.font === null
        ? trackerFontFamily
        : `"${system.font.family.replaceAll(/["\\]/g, '')}", monospace`,
    fontSize:
      system.font === null
        ? terminalFontSizeOf(textSize)
        : Math.round(system.font.points * pixelsPerPoint),
    cursorStyle: cursorStyleOfShape[system.cursorShape],
    cursorBlink: system.cursorBlink,
  };
}
