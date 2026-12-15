import { isNewerVersion } from '@tracker/core';
import type { ReleaseView } from '@tracker/core/types';

export type LatestRelease = () => Promise<string | null>;

export interface ReleaseWatch {
  readonly view: () => ReleaseView;
  readonly check: () => Promise<void>;
  readonly stop: () => void;
}

export interface ReleaseWatchOptions {
  readonly current: string;
  readonly latestRelease: LatestRelease | null;
  readonly checkMs: number;
}

const defaultRegistry = 'https://registry.npmjs.org';
const registryTimeoutMs = 10_000;
export const releaseCheckMs = 24 * 60 * 60 * 1000;
export const updateCommand = 'trk update';

export function npmRegistryOf(env: NodeJS.ProcessEnv): string {
  return (env['TRK_NPM_REGISTRY']?.trim() || defaultRegistry).replace(/\/+$/, '');
}

function versionOf(manifest: unknown): string | null {
  if (typeof manifest !== 'object' || manifest === null || !('version' in manifest)) return null;
  return typeof manifest.version === 'string' ? manifest.version : null;
}

export function npmLatestRelease(env: NodeJS.ProcessEnv): LatestRelease {
  const url = `${npmRegistryOf(env)}/tabline/latest`;
  return async () => {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(registryTimeoutMs),
      });
      if (!response.ok) return null;
      return versionOf(await response.json());
    } catch {
      return null;
    }
  };
}

export function startReleaseWatch(options: ReleaseWatchOptions): ReleaseWatch {
  const { current, latestRelease } = options;
  let available: string | null = null;
  const check = async () => {
    if (latestRelease === null) return;
    const latest = await latestRelease();
    if (latest === null) return;
    available = isNewerVersion(latest, current) ? latest : null;
  };
  const timer =
    latestRelease === null
      ? null
      : setInterval(() => {
          void check();
        }, options.checkMs);
  timer?.unref();
  return {
    view: () => ({
      current,
      available,
      updateCommand: available === null ? null : updateCommand,
    }),
    check,
    stop: () => {
      if (timer !== null) clearInterval(timer);
    },
  };
}
