import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export type LaunchCommand =
  | { readonly found: true; readonly path: string }
  | { readonly found: false; readonly problem: string };

function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function launchCommandOf(command: string, env: NodeJS.ProcessEnv): LaunchCommand {
  const wanted = command.trim();
  if (wanted === '') return { found: false, problem: 'Name the command to run' };
  if (wanted.endsWith(';')) return { found: false, problem: `${wanted} cannot end in ;` };
  if (wanted.includes('/')) {
    if (!isAbsolute(wanted)) {
      return {
        found: false,
        problem: `${wanted} must be a name on PATH or an absolute path`,
      };
    }
    return isExecutableFile(wanted)
      ? { found: true, path: wanted }
      : { found: false, problem: `${wanted} is not an executable file` };
  }
  const folders = (env['PATH'] ?? '').split(':').filter((folder) => isAbsolute(folder));
  const path = folders.map((folder) => join(folder, wanted)).find(isExecutableFile);
  return path === undefined
    ? { found: false, problem: `${wanted} was not found on PATH` }
    : { found: true, path };
}
