import { createStoredSetting } from './stored-setting.ts';

export const defaultDevicePanelWidth = 380;
export const minDevicePanelWidth = 280;
export const maxDevicePanelWidth = 640;

export function parseDevicePanelWidth(raw: string | null): number {
  const width = Number(raw ?? '');
  if (raw === null || raw.trim() === '' || !Number.isFinite(width)) return defaultDevicePanelWidth;
  return Math.min(maxDevicePanelWidth, Math.max(minDevicePanelWidth, Math.round(width)));
}

export const devicePanelWidthSetting = createStoredSetting(
  'tracker.devicePanelWidth',
  parseDevicePanelWidth,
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
