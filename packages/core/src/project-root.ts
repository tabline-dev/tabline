import { execFile, execFileSync } from 'node:child_process';

const gitWaitMs = 3000;
const rootArgs = (cwd: string) => ['-C', cwd, 'rev-parse', '--show-toplevel'];

export function projectRootOf(cwd: string): string {
  try {
    return execFileSync('git', rootArgs(cwd), {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: gitWaitMs,
    }).trim();
  } catch {
    return cwd;
  }
}

export function findProjectRoot(cwd: string): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', rootArgs(cwd), { encoding: 'utf8', timeout: gitWaitMs }, (error, stdout) => {
      const root = stdout.trim();
      resolve(error === null && root !== '' ? root : cwd);
    });
  });
}
