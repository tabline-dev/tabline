import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { textSizeSetting, themeSetting } from '../src/workbench/settings.ts';
import { useAppearanceOnDocument } from '../src/workbench/use-appearance.ts';

const root = document.documentElement;

describe('useAppearanceOnDocument', () => {
  beforeEach(() => {
    localStorage.clear();
    delete root.dataset['theme'];
    root.style.removeProperty('--text-base');
  });

  it('leaves the theme to the system and sets a 16 pixel base by default', () => {
    renderHook(() => {
      useAppearanceOnDocument();
    });
    expect(root.dataset['theme']).toBeUndefined();
    expect(root.style.getPropertyValue('--text-base')).toBe('16px');
  });

  it('applies a theme and text size as soon as they are chosen', () => {
    renderHook(() => {
      useAppearanceOnDocument();
    });
    act(() => {
      themeSetting.write('dark');
      textSizeSetting.write('large');
    });
    expect(root.dataset['theme']).toBe('dark');
    expect(root.style.getPropertyValue('--text-base')).toBe('18px');
    act(() => {
      themeSetting.write('system');
    });
    expect(root.dataset['theme']).toBeUndefined();
  });
});
