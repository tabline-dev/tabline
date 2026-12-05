import { mkdirSync } from 'node:fs';
import { enableCompileCache } from 'node:module';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export function compileCacheFolder(env: NodeJS.ProcessEnv, home: string): string | null {
  const named = env['XDG_CACHE_HOME'];
  if (named !== undefined && isAbsolute(named)) return join(named, 'tracker', 'node-compile-cache');
  if (!isAbsolute(home)) return null;
  return join(home, '.cache', 'tracker', 'node-compile-cache');
}

export function enableUserCompileCache(
  env: NodeJS.ProcessEnv = process.env,
  findHome: () => string = homedir,
): void {
  let folder: string | null;
  try {
    folder = compileCacheFolder(env, findHome());
    if (folder === null) return;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  } catch {
    return;
  }
  enableCompileCache(folder);
}
