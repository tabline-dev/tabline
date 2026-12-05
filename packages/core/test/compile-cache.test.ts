import { describe, expect, it } from 'vitest';
import { compileCacheFolder } from '../src/compile-cache.ts';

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
});
