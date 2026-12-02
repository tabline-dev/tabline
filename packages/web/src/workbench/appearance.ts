export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'small' | 'medium' | 'large';

export const themes: readonly Theme[] = ['system', 'light', 'dark'];
export const textSizes: readonly TextSize[] = ['small', 'medium', 'large'];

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

export function terminalFontSizeOf(textSize: TextSize): number {
  return Math.round((terminalPixelsAtMedium * textSizePixels[textSize]) / textSizePixels.medium);
}
