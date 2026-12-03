export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'small' | 'medium' | 'large';
export type TerminalLook = 'system' | 'tracker';
export type ScrollSpeed = 'slow' | 'normal' | 'fast';

export const themes: readonly Theme[] = ['system', 'light', 'dark'];
export const textSizes: readonly TextSize[] = ['small', 'medium', 'large'];
export const terminalLooks: readonly TerminalLook[] = ['system', 'tracker'];
export const scrollSpeeds: readonly ScrollSpeed[] = ['slow', 'normal', 'fast'];

export const scrollSpeedMultipliers: Readonly<Record<ScrollSpeed, number>> = {
  slow: 0.5,
  normal: 1,
  fast: 2,
};

export const textSizePixels: Readonly<Record<TextSize, number>> = {
  small: 14,
  medium: 16,
  large: 18,
};

const terminalPixelsAtMedium = 13;

export function parseTheme(raw: string | null): Theme {
  return themes.find((theme) => theme === raw) ?? 'system';
}

export function parseTextSize(raw: string | null): TextSize {
  return textSizes.find((size) => size === raw) ?? 'medium';
}

export function parseTerminalLook(raw: string | null): TerminalLook {
  return terminalLooks.find((look) => look === raw) ?? 'system';
}

export function parseScrollSpeed(raw: string | null): ScrollSpeed {
  return scrollSpeeds.find((speed) => speed === raw) ?? 'normal';
}

export function terminalFontSizeOf(textSize: TextSize): number {
  return Math.round((terminalPixelsAtMedium * textSizePixels[textSize]) / textSizePixels.medium);
}
