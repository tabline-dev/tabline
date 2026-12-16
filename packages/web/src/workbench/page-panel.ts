import { createStoredSetting } from './stored-setting.ts';

export const defaultPagePanelWidth = 380;
export const minPagePanelWidth = 280;
export const maxPagePanelWidth = 640;

export function parsePagePanelWidth(raw: string | null): number {
  const width = Number(raw ?? '');
  if (raw === null || raw.trim() === '' || !Number.isFinite(width)) return defaultPagePanelWidth;
  return Math.min(maxPagePanelWidth, Math.max(minPagePanelWidth, Math.round(width)));
}

export const pagePanelWidthSetting = createStoredSetting(
  'tracker.devicePanelWidth',
  parsePagePanelWidth,
  (width) => String(width),
);

export type DeviceKind = 'phone' | 'tablet' | 'computer' | 'unknown';

const kindPatterns: readonly (readonly [RegExp, DeviceKind])[] = [
  [/ipad|tablet|\btab\b/i, 'tablet'],
  [/iphone|android|phone/i, 'phone'],
  [/\bmac|windows|linux|chromebook|laptop|computer/i, 'computer'],
];

export function deviceKindOf(name: string): DeviceKind {
  return kindPatterns.find(([pattern]) => pattern.test(name))?.[1] ?? 'unknown';
}
