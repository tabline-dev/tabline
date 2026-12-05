import { describe, expect, it } from 'vitest';
import { breadcrumbOf, recentChoicesOf, startingPointOf } from '../src/workbench/folder-browser.ts';

describe('breadcrumbOf', () => {
  it('names the root and every folder down to the current one', () => {
    expect(breadcrumbOf('/home/me/code')).toEqual([
      { label: '/', path: '/' },
      { label: 'home', path: '/home' },
      { label: 'me', path: '/home/me' },
      { label: 'code', path: '/home/me/code' },
    ]);
  });

  it('is only the root at the root', () => {
    expect(breadcrumbOf('/')).toEqual([{ label: '/', path: '/' }]);
  });
});

describe('startingPointOf', () => {
  it('starts in the home folder when the row is empty', () => {
    expect(startingPointOf('  ')).toEqual({ folder: '~', focusedName: null });
  });

  it('starts in the parent of the row folder, on that folder', () => {
    expect(startingPointOf('/home/me/code/')).toEqual({ folder: '/home/me', focusedName: 'code' });
    expect(startingPointOf('~/code')).toEqual({ folder: '~', focusedName: 'code' });
    expect(startingPointOf('/srv')).toEqual({ folder: '/', focusedName: 'srv' });
  });

  it('starts in the root or home folder itself when the row holds it', () => {
    expect(startingPointOf('/')).toEqual({ folder: '/', focusedName: null });
    expect(startingPointOf('~')).toEqual({ folder: '~', focusedName: null });
  });
});

describe('recentChoicesOf', () => {
  it('keeps at most 8 folders that are not already chosen, in order', () => {
    const recent = Array.from({ length: 12 }, (_, index) => `/srv/app-${String(index)}`);
    expect(recentChoicesOf(recent, ['/srv/app-0/', '/srv/app-2'])).toEqual([
      '/srv/app-1',
      ...recent.slice(3, 10),
    ]);
  });
});
