import { isNewerVersion, publishedPackageName, releaseNotesOf } from '@tracker/core';
import type { ReleaseNotes, ReleaseView } from '@tracker/core/types';

export interface PublishedRelease {
  readonly version: string;
  readonly notes: ReleaseNotes;
}

export type LatestRelease = () => Promise<PublishedRelease | null>;

export interface ReleaseWatch {
  readonly view: () => ReleaseView;
  readonly check: () => Promise<void>;
  readonly stop: () => void;
}

export interface ReleaseWatchOptions {
  readonly current: string;
  readonly currentNotes: ReleaseNotes;
  readonly latestRelease: LatestRelease | null;
  readonly checkMs: number;
}

const defaultRegistry = 'https://registry.npmjs.org';
const registryTimeoutMs = 10_000;
export const releaseCheckMs = 24 * 60 * 60 * 1000;
export const updateCommand = 'tabline update';

export function npmRegistryOf(env: NodeJS.ProcessEnv): string {
  return (env['TABLINE_NPM_REGISTRY']?.trim() || defaultRegistry).replace(/\/+$/, '');
}

function publishedReleaseOf(manifest: unknown): PublishedRelease | null {
  if (typeof manifest !== 'object' || manifest === null || !('version' in manifest)) return null;
  if (typeof manifest.version !== 'string') return null;
  return { version: manifest.version, notes: releaseNotesOf(manifest) };
}

export function npmLatestRelease(env: NodeJS.ProcessEnv): LatestRelease {
  const url = `${npmRegistryOf(env)}/${publishedPackageName}/latest`;
  return async () => {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(registryTimeoutMs),
      });
      if (!response.ok) return null;
      return publishedReleaseOf(await response.json());
    } catch {
      return null;
    }
  };
}

export function startReleaseWatch(options: ReleaseWatchOptions): ReleaseWatch {
  const { current, currentNotes, latestRelease } = options;
  let available: PublishedRelease | null = null;
  const check = async () => {
    if (latestRelease === null) return;
    const latest = await latestRelease();
    if (latest === null) return;
    available = isNewerVersion(latest.version, current) ? latest : null;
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
      currentNotes,
      available: available?.version ?? null,
      availableNotes: available?.notes ?? null,
      updateCommand: available === null ? null : updateCommand,
    }),
    check,
    stop: () => {
      if (timer !== null) clearInterval(timer);
    },
  };
}
