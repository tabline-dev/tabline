import { basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const tourProgramPath = fileURLToPath(
  new URL(`./tour-session${extname(import.meta.url)}`, import.meta.url),
);

const nodeProgram = /^node(\.exe)?$/;

export function runsProgram(commandLine: readonly string[], programPath: string): boolean {
  const joined = commandLine.join(' ');
  const at = joined.indexOf(` ${programPath}`);
  if (at === -1) return false;
  const after = joined.slice(at + programPath.length + 1);
  if (after !== '' && !after.startsWith(' ')) return false;
  return nodeProgram.test(basename(joined.slice(0, at)));
}

export function isTourStandInCommandLine(commandLine: readonly string[]): boolean {
  return runsProgram(commandLine, tourProgramPath);
}
