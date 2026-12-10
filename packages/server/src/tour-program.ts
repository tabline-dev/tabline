import { fileURLToPath } from 'node:url';

export const tourProgramPath = fileURLToPath(new URL('./tour-session.ts', import.meta.url));

export function runsProgram(commandLine: readonly string[], programPath: string): boolean {
  const [, ...rest] = commandLine;
  const joined = rest.join(' ');
  return joined === programPath || joined.startsWith(`${programPath} `);
}

export function isTourStandInCommandLine(commandLine: readonly string[]): boolean {
  return runsProgram(commandLine, tourProgramPath);
}
