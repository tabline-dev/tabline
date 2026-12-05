import { describe, expect, it } from 'vitest';
import { compileCacheFolder, enableUserCompileCache } from '../src/compile-cache.ts';

describe('compileCacheFolder', () => {
  it('keeps the compiled code under the user cache folder named by XDG_CACHE_HOME', () => {
    expect(compileCacheFolder({ XDG_CACHE_HOME: '/data/cache' }, '/home/me')).toBe(
      '/data/cache/tracker/node-compile-cache',
    );
  });

  it.each([
    ['unset', {}],
    ['empty', { XDG_CACHE_HOME: '' }],
    ['relative', { XDG_CACHE_HOME: 'cache' }],
  ])('falls back to ~/.cache when XDG_CACHE_HOME is %s', (_, env) => {
    expect(compileCacheFolder(env, '/home/me')).toBe('/home/me/.cache/tracker/node-compile-cache');
  });

  it.each([
    ['empty', ''],
    ['relative', 'home'],
  ])('has no folder when XDG_CACHE_HOME is unset and the home folder is %s', (_, home) => {
    expect(compileCacheFolder({}, home)).toBeNull();
  });
});

describe('enableUserCompileCache', () => {
  it('runs without the cache when the home folder cannot be found', () => {
    expect(() => {
      enableUserCompileCache({}, () => {
        throw new Error('no home folder for this user');
      });
    }).not.toThrow();
  });
});
