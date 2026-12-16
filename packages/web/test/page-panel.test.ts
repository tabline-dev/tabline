import { describe, expect, it } from 'vitest';
import {
  defaultPagePanelWidth,
  deviceKindOf,
  maxPagePanelWidth,
  minPagePanelWidth,
  parsePagePanelWidth,
} from '../src/workbench/page-panel.ts';

describe('the side panel of a page', () => {
  it('keeps a stored width within its limits and falls back to the default', () => {
    expect(parsePagePanelWidth('450')).toBe(450);
    expect(parsePagePanelWidth('10')).toBe(minPagePanelWidth);
    expect(parsePagePanelWidth('9000')).toBe(maxPagePanelWidth);
    expect(parsePagePanelWidth(null)).toBe(defaultPagePanelWidth);
    expect(parsePagePanelWidth('wide')).toBe(defaultPagePanelWidth);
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
