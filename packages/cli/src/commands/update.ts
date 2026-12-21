import { spawnSync } from 'node:child_process';
import {
  installKindOf,
  isNewerVersion,
  packageRoot,
  packageVersion,
  publishedPackageName,
} from '@tracker/core';
import type { Io } from '../io.ts';

export const updateUsage = 'tabline update';

const pluginCommands = [
  ['plugin', 'marketplace', 'update', 'tracker'],
  ['plugin', 'update', 'tracker@tracker'],
] as const;

const pluginCommandLine = pluginCommands.map((args) => `claude ${args.join(' ')}`).join(' && ');

function runProgram(program: string, args: readonly string[], io: Io): string | null {
  const result = spawnSync(program, args, { env: io.env, cwd: io.cwd, encoding: 'utf8' });
  if (result.error !== undefined) return result.error.message;
  if (result.status === 0) return null;
  const output = `${result.stderr}\n${result.stdout}`.trim();
  return output.split('\n')[0] ?? `exit ${String(result.status)}`;
}

export async function runUpdateCommand(
  args: readonly string[],
  io: Io,
  root: string = packageRoot,
): Promise<number> {
  if (args.length > 0) {
    io.err(`tabline: Usage: ${updateUsage}`);
    return 1;
  }
  if (installKindOf(root) === 'source-checkout') {
    io.err(
      'tabline: This Tabline runs from a git checkout; update it with git pull, npm install and npm run build',
    );
    return 1;
  }
  const current = packageVersion(root);
  const { npmLatestRelease } = await import('@tracker/server');
  const latest = await npmLatestRelease(io.env)();
  if (latest === null) {
    io.err('tabline: Could not get the latest Tabline release from npm');
    return 1;
  }
  if (!isNewerVersion(latest.version, current)) {
    io.out(`Tabline ${current} is up to date`);
    return 0;
  }
  const installArgs = ['install', '-g', `${publishedPackageName}@${latest.version}`];
  const installFailure = runProgram('npm', installArgs, io);
  if (installFailure !== null) {
    io.err(`tabline: npm ${installArgs.join(' ')} failed: ${installFailure}`);
    return 1;
  }
  io.out(`Updated Tabline ${current} to ${latest.version}`);
  for (const pluginArgs of pluginCommands) {
    const pluginFailure = runProgram('claude', pluginArgs, io);
    if (pluginFailure !== null) {
      io.err(`tabline: The plugin was not updated (${pluginFailure}); run: ${pluginCommandLine}`);
      return 1;
    }
  }
  io.out('Restart tabline board and the running Claude Code sessions to load it');
  return 0;
}
