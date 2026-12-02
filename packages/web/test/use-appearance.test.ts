import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textSizeSetting, themeSetting } from '../src/workbench/settings.ts';
import { useAppearanceOnDocument } from '../src/workbench/use-appearance.ts';

const root = document.documentElement;

function resetRoot(): void {
  localStorage.clear();
  delete root.dataset['theme'];
  delete root.dataset['textSize'];
}

describe('useAppearanceOnDocument', () => {
  beforeEach(resetRoot);

  it('leaves the theme to the system and uses the medium text size by default', () => {
    renderHook(() => {
      useAppearanceOnDocument();
    });
    expect(root.dataset['theme']).toBeUndefined();
    expect(root.dataset['textSize']).toBe('medium');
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
    expect(root.dataset['textSize']).toBe('large');
    act(() => {
      themeSetting.write('system');
    });
    expect(root.dataset['theme']).toBeUndefined();
  });
});

describe('the appearance script loaded before the board', () => {
  const source = readFileSync(join(import.meta.dirname, '../public/appearance.js'), 'utf8');
  const runScript = () => {
    runInNewContext(source, { document, localStorage });
  };

  beforeEach(resetRoot);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('puts the stored theme and text size on the page root', () => {
    localStorage.setItem('tracker.theme', 'dark');
    localStorage.setItem('tracker.textSize', 'small');
    runScript();
    expect(root.dataset['theme']).toBe('dark');
    expect(root.dataset['textSize']).toBe('small');
  });

  it('leaves the page root alone when nothing is stored', () => {
    runScript();
    expect(root.dataset['theme']).toBeUndefined();
    expect(root.dataset['textSize']).toBeUndefined();
  });

  it('leaves the page root alone when storage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage unavailable');
      },
    });
    expect(runScript).not.toThrow();
    expect(root.dataset['theme']).toBeUndefined();
  });
});
