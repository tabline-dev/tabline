import { describe, expect, it } from 'vitest';
import { deviceKindOf } from '../src/workbench/device-kind.ts';

describe('a device name', () => {
  it('tells the kind of a device from its name', () => {
    expect(deviceKindOf('iPhone Safari')).toBe('phone');
    expect(deviceKindOf('Android Chrome')).toBe('phone');
    expect(deviceKindOf('iPad Safari')).toBe('tablet');
    expect(deviceKindOf('Galaxy Tab Chrome')).toBe('tablet');
    expect(deviceKindOf('Windows Chrome')).toBe('computer');
    expect(deviceKindOf('Санжи')).toBe('unknown');
  });
});
