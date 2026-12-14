import { chmodSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const executableBits = 0o111;

export function spawnHelperPathOf(
  ptyDir: string,
  platform: NodeJS.Platform,
  arch: string,
): string | null {
  if (platform !== 'darwin') return null;
  return join(ptyDir, 'prebuilds', `${platform}-${arch}`, 'spawn-helper');
}

export function makeExecutable(path: string): void {
  let mode: number;
  try {
    mode = statSync(path).mode;
  } catch {
    return;
  }
  if ((mode & executableBits) === executableBits) return;
  try {
    chmodSync(path, mode | executableBits);
  } catch {
    return;
  }
}

export function makePtySpawnHelperExecutable(): void {
  const ptyDir = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
  const helper = spawnHelperPathOf(ptyDir, process.platform, process.arch);
  if (helper !== null) makeExecutable(helper);
}
