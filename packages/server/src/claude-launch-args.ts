import { claudeArgumentsOf, isClaudeCommandLine } from './claude-process.ts';

const flagsWithValue: ReadonlySet<string> = new Set([
  '--channels',
  '--model',
  '--permission-mode',
  '--add-dir',
  '--settings',
  '--mcp-config',
  '--append-system-prompt',
  '--fallback-model',
]);
const flagsAlone: ReadonlySet<string> = new Set(['--dangerously-skip-permissions', '--verbose']);
const sessionFlagsWithValue: ReadonlySet<string> = new Set(['--session-id']);
const sessionFlagsWithOptionalValue: ReadonlySet<string> = new Set(['--resume', '-r']);
const sessionFlagsAlone: ReadonlySet<string> = new Set(['--continue', '-c', '--fork-session']);

function flagName(argument: string): string {
  const equals = argument.indexOf('=');
  return argument.startsWith('--') && equals !== -1 ? argument.slice(0, equals) : argument;
}

function isValue(argument: string | undefined): argument is string {
  return argument !== undefined && !argument.startsWith('-');
}

function passesThroughTmux(argument: string): boolean {
  return !argument.endsWith(';');
}

function withoutFirstRun(args: readonly string[], run: readonly string[]): readonly string[] {
  if (run.length === 0) return args;
  for (let start = 0; start + run.length <= args.length; start += 1) {
    if (run.every((argument, offset) => args[start + offset] === argument)) {
      return [...args.slice(0, start), ...args.slice(start + run.length)];
    }
  }
  return args;
}

export function launchArgsFromCommandLine(
  commandLine: readonly string[],
  profileArgs: readonly string[] = [],
): string[] | null {
  if (!isClaudeCommandLine(commandLine)) return null;
  const args = withoutFirstRun(claudeArgumentsOf(commandLine) ?? [], profileArgs);
  const kept: string[] = [];
  let index = 0;
  while (index < args.length) {
    const argument = args[index] ?? '';
    const name = flagName(argument);
    const inline = name !== argument;
    const next = args[index + 1];
    if (sessionFlagsAlone.has(argument) || (inline && sessionFlagsWithOptionalValue.has(name))) {
      index += 1;
    } else if (sessionFlagsWithOptionalValue.has(argument)) {
      index += isValue(next) ? 2 : 1;
    } else if (sessionFlagsWithValue.has(name)) {
      if (!inline && !isValue(next)) return null;
      index += inline ? 1 : 2;
    } else if (flagsAlone.has(argument)) {
      kept.push(argument);
      index += 1;
    } else if (flagsWithValue.has(name) && inline) {
      kept.push(argument);
      index += 1;
    } else if (flagsWithValue.has(name) && isValue(next)) {
      kept.push(argument, next);
      index += 2;
    } else {
      return null;
    }
  }
  return kept.every(passesThroughTmux) ? kept : null;
}
