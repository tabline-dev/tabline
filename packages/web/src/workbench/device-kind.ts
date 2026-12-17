export type DeviceKind = 'phone' | 'tablet' | 'computer' | 'unknown';

const kindPatterns: readonly (readonly [RegExp, DeviceKind])[] = [
  [/ipad|tablet|\btab\b/i, 'tablet'],
  [/iphone|android|phone/i, 'phone'],
  [/\bmac|windows|linux|chromebook|laptop|computer/i, 'computer'],
];

export function deviceKindOf(name: string): DeviceKind {
  return kindPatterns.find(([pattern]) => pattern.test(name))?.[1] ?? 'unknown';
}
