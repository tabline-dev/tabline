import { describe, expect, it } from 'vitest';
import {
  defaultDevicePanelWidth,
  deviceKindOf,
  maxDevicePanelWidth,
  minDevicePanelWidth,
  parseDevicePanelWidth,
} from '../src/workbench/device-panel.ts';

describe('the Devices panel', () => {
  it('keeps a stored width within its limits and falls back to the default', () => {
    expect(parseDevicePanelWidth('450')).toBe(450);
    expect(parseDevicePanelWidth('10')).toBe(minDevicePanelWidth);
    expect(parseDevicePanelWidth('9000')).toBe(maxDevicePanelWidth);
    expect(parseDevicePanelWidth(null)).toBe(defaultDevicePanelWidth);
    expect(parseDevicePanelWidth('wide')).toBe(defaultDevicePanelWidth);
  });

  it('tells the kind of a device from its name', () => {
    expect(deviceKindOf('iPhone Safari')).toBe('phone');
    expect(deviceKindOf('Android Chrome')).toBe('phone');
    expect(deviceKindOf('iPad Safari')).toBe('tablet');
    expect(deviceKindOf('Galaxy Tab Chrome')).toBe('tablet');
    expect(deviceKindOf('Windows Chrome')).toBe('computer');
    expect(deviceKindOf('Санжи')).toBe('unknown');
  });
});
