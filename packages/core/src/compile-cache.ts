import { mkdirSync } from 'node:fs';
import { enableCompileCache } from 'node:module';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export function compileCacheFolder(env: NodeJS.ProcessEnv, home: string): string {
  const named = env['XDG_CACHE_HOME'];
  const cacheHome = named !== undefined && isAbsolute(named) ? named : join(home, '.cache');
  return join(cacheHome, 'tracker', 'node-compile-cache');
}

export function enableUserCompileCache(env: NodeJS.ProcessEnv = process.env): void {
  const folder = compileCacheFolder(env, homedir());
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  } catch {
    return;
  }
  enableCompileCache(folder);
}
