import { execFile, spawn } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, extname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const defaultSettleMs = 3000;
const pathConversionTimeoutMs = 3000;

const programExtensions: ReadonlySet<string> = new Set([
  '.app',
  '.appimage',
  '.bat',
  '.cmd',
  '.com',
  '.command',
  '.desktop',
  '.exe',
  '.hta',
  '.jar',
  '.lnk',
  '.msi',
  '.pif',
  '.ps1',
  '.reg',
  '.scr',
  '.terminal',
  '.tool',
  '.url',
  '.vbe',
  '.vbs',
  '.webloc',
  '.workflow',
  '.wsf',
]);
const windowsScriptExtensions: ReadonlySet<string> = new Set(['.js', '.jse']);

export type DesktopOpening = 'opened' | 'is-a-program' | 'failed';

export interface DesktopFiles {
  readonly available: boolean;
  readonly open: (path: string) => Promise<DesktopOpening>;
}

export interface DesktopSystem {
  readonly platform: NodeJS.Platform;
  readonly env: NodeJS.ProcessEnv;
  readonly settleMs?: number;
}

type Desktop = 'mac' | 'windows' | 'linux';

const openers: Readonly<Record<Desktop, string>> = {
  mac: 'open',
  windows: 'explorer.exe',
  linux: 'xdg-open',
};

export function createDesktopFiles(system: DesktopSystem): DesktopFiles {
  const { env, settleMs = defaultSettleMs } = system;
  const desktop = desktopOf(system);
  if (desktop === null || !isOnPath(openers[desktop], env)) {
    return { available: false, open: () => Promise.resolve('failed') };
  }
  return {
    available: true,
    open: async (path) => {
      if (startsAsProgram(path, desktop)) return 'is-a-program';
      try {
        const target = desktop === 'windows' ? await windowsPathOf(path, env) : path;
        const exitCode = await exitCodeWithin(settleMs, openers[desktop], target, env);
        const reportsFailure = desktop !== 'windows';
        return reportsFailure && exitCode !== null && exitCode !== 0 ? 'failed' : 'opened';
      } catch {
        return 'failed';
      }
    },
  };
}

export async function openWebLink(url: string, system: DesktopSystem): Promise<boolean> {
  const { env, settleMs = defaultSettleMs } = system;
  const desktop = desktopOf(system);
  if (desktop === null || !isOnPath(openers[desktop], env)) return false;
  try {
    const exitCode = await exitCodeWithin(settleMs, openers[desktop], url, env);
    return desktop === 'windows' || exitCode === null || exitCode === 0;
  } catch {
    return false;
  }
}

function desktopOf({ platform, env }: DesktopSystem): Desktop | null {
  if (platform === 'darwin') return 'mac';
  if (platform !== 'linux') return null;
  if (isSet(env['WSL_DISTRO_NAME'])) return 'windows';
  return isSet(env['DISPLAY']) || isSet(env['WAYLAND_DISPLAY']) ? 'linux' : null;
}

function isSet(value: string | undefined): boolean {
  return value !== undefined && value !== '';
}

function isOnPath(program: string, env: NodeJS.ProcessEnv): boolean {
  return (env['PATH'] ?? '')
    .split(delimiter)
    .filter((folder) => folder !== '')
    .some((folder) => {
      try {
        accessSync(join(folder, program), constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
}

function startsAsProgram(path: string, desktop: Desktop): boolean {
  const extension = extname(path).toLowerCase();
  if (programExtensions.has(extension)) return true;
  if (desktop === 'windows') return windowsScriptExtensions.has(extension);
  return desktop === 'mac' && (statSync(path).mode & 0o111) !== 0;
}

async function windowsPathOf(path: string, env: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFileAsync('wslpath', ['-w', path], {
    encoding: 'utf8',
    env,
    timeout: pathConversionTimeoutMs,
  });
  return stdout.trimEnd();
}

function exitCodeWithin(
  settleMs: number,
  program: string,
  path: string,
  env: NodeJS.ProcessEnv,
): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, [path], { detached: true, stdio: 'ignore', env });
    const settled = setTimeout(() => {
      resolve(null);
    }, settleMs);
    child.once('error', (error) => {
      clearTimeout(settled);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(settled);
      resolve(code ?? 1);
    });
    child.unref();
  });
}
