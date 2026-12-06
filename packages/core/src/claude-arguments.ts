export const claudeArgumentLimits = { count: 64, length: 4096 } as const;

export type ClaudeArgumentsReading =
  | { readonly ok: true; readonly args: string[] }
  | { readonly ok: false; readonly error: string };

const boardManagedFlags: readonly string[] = ['--resume', '-r', '--continue', '-c', '--session-id'];

const separators = new Set([' ', '\t', '\n', '\r']);

type Quoting = 'none' | 'single' | 'double';

function splitShellStyle(text: string): ClaudeArgumentsReading {
  const args: string[] = [];
  let current = '';
  let started = false;
  let quoting: Quoting = 'none';
  let index = 0;
  while (index < text.length) {
    const character = text.charAt(index);
    const next = text.charAt(index + 1);
    index += 1;
    if (quoting === 'single') {
      if (character === "'") quoting = 'none';
      else current += character;
    } else if (quoting === 'double') {
      if (character === '"') quoting = 'none';
      else if (character === '\\' && (next === '"' || next === '\\')) {
        current += next;
        index += 1;
      } else current += character;
    } else if (separators.has(character)) {
      if (started) args.push(current);
      current = '';
      started = false;
    } else {
      started = true;
      if (character === "'") quoting = 'single';
      else if (character === '"') quoting = 'double';
      else if (character === '\\') {
        if (index >= text.length) {
          return { ok: false, error: 'The arguments end in a lone backslash' };
        }
        current += next;
        index += 1;
      } else current += character;
    }
  }
  if (quoting !== 'none') return { ok: false, error: `Close the ${quoting} quote` };
  if (started) args.push(current);
  return { ok: true, args };
}

function boardManagedFlagOf(argument: string): string | undefined {
  return boardManagedFlags.find(
    (flag) => argument === flag || (flag.startsWith('--') && argument.startsWith(`${flag}=`)),
  );
}

export function claudeArgumentsProblem(args: readonly string[]): string | null {
  if (args.length > claudeArgumentLimits.count) {
    return `Give at most ${String(claudeArgumentLimits.count)} Claude arguments`;
  }
  for (const argument of args) {
    if (argument.length > claudeArgumentLimits.length) {
      return `Each Claude argument must be at most ${String(claudeArgumentLimits.length)} characters`;
    }
    if (/[\n\r\0]/.test(argument)) {
      return 'A Claude argument cannot contain a line break or a NUL character';
    }
    if (argument.endsWith('\\;')) {
      return 'A Claude argument cannot end in a backslash and a semicolon';
    }
    const managed = boardManagedFlagOf(argument);
    if (managed !== undefined) {
      return `The board resumes and continues sessions itself; remove ${managed}`;
    }
  }
  return null;
}

export function parseClaudeArguments(text: string): ClaudeArgumentsReading {
  const reading = splitShellStyle(text);
  if (!reading.ok) return reading;
  const problem = claudeArgumentsProblem(reading.args);
  return problem === null ? reading : { ok: false, error: problem };
}

const bareArgument = /^[A-Za-z0-9_@%+=:,./-]+$/;

function quotedArgument(argument: string): string {
  if (bareArgument.test(argument)) return argument;
  return `'${argument.replaceAll("'", `'\\''`)}'`;
}

export function formatClaudeArguments(args: readonly string[]): string {
  return args.map(quotedArgument).join(' ');
}
