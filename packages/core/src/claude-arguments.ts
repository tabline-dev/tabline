export const claudeArgumentLimits = { count: 64, length: 4096 } as const;

export type ClaudeArgumentsReading =
  | { readonly ok: true; readonly args: string[] }
  | { readonly ok: false; readonly error: string };

const boardManagedLongFlags: ReadonlySet<string> = new Set([
  '--resume',
  '--continue',
  '--session-id',
  '--fork-session',
  '--from-pr',
]);
const boardManagedShortFlags: ReadonlySet<string> = new Set(['r', 'c']);
const printLongFlag = '--print';
const printShortFlag = 'p';
const exitingLongFlags: ReadonlySet<string> = new Set(['--version', '--help']);
const exitingShortFlags: ReadonlySet<string> = new Set(['v', 'h']);

const longFlagsAlone: ReadonlySet<string> = new Set([
  '--verbose',
  '--dangerously-skip-permissions',
  '--allow-dangerously-skip-permissions',
  '--ide',
  '--strict-mcp-config',
  '--include-partial-messages',
  '--replay-user-messages',
  '--disable-slash-commands',
  '--chrome',
  '--no-chrome',
  '--mcp-debug',
]);
const longFlagsWithOneValue: ReadonlySet<string> = new Set([
  '--model',
  '--permission-mode',
  '--fallback-model',
  '--append-system-prompt',
  '--system-prompt',
  '--settings',
  '--agent',
  '--agents',
  '--output-format',
  '--input-format',
  '--setting-sources',
  '--permission-prompt-tool',
  '--max-budget-usd',
  '--json-schema',
]);

const separators = new Set([' ', '\t', '\n', '\r']);

type Quoting = 'none' | 'single' | 'double';

export function splitClaudeArguments(text: string): ClaudeArgumentsReading {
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

type ValuesAllowed = 'none' | 'one' | 'many';

interface FlagReading {
  readonly problem: string | null;
  readonly valuesAfter: ValuesAllowed;
}

function managedFlagProblem(named: string): string {
  return `The board resumes and continues sessions itself; remove ${named}`;
}

function printModeProblem(named: string): string {
  return `Print mode answers once and exits, so a board session cannot use it; remove ${named}`;
}

function exitingFlagProblem(named: string): string {
  return `Claude only prints and exits with ${named}, so a board session cannot use it; remove ${named}`;
}

const doubleDashProblem =
  'The board adds its own flags after these, so -- cannot end them; remove --';

function firstPromptProblem(argument: string): string {
  return `A first prompt belongs in the session, not its launch arguments; remove "${argument}"`;
}

function readLongFlag(argument: string): FlagReading {
  const equals = argument.indexOf('=');
  const name = equals === -1 ? argument : argument.slice(0, equals);
  if (boardManagedLongFlags.has(name))
    return { problem: managedFlagProblem(name), valuesAfter: 'none' };
  if (name === printLongFlag) return { problem: printModeProblem(name), valuesAfter: 'none' };
  if (exitingLongFlags.has(name)) return { problem: exitingFlagProblem(name), valuesAfter: 'none' };
  if (equals !== -1 || longFlagsAlone.has(name)) return { problem: null, valuesAfter: 'none' };
  return { problem: null, valuesAfter: longFlagsWithOneValue.has(name) ? 'one' : 'many' };
}

function readShortFlags(argument: string): FlagReading {
  const letters = argument.slice(1);
  const first = letters.charAt(0);
  if (boardManagedShortFlags.has(first)) {
    return { problem: managedFlagProblem(argument), valuesAfter: 'none' };
  }
  if (first === printShortFlag) return { problem: printModeProblem(argument), valuesAfter: 'none' };
  if (exitingShortFlags.has(first)) {
    return { problem: exitingFlagProblem(argument), valuesAfter: 'none' };
  }
  return { problem: null, valuesAfter: letters.length === 1 ? 'many' : 'none' };
}

function isFlag(argument: string): boolean {
  return argument.startsWith('-') && argument !== '-';
}

function structureProblem(args: readonly string[]): string | null {
  let valuesAllowed: ValuesAllowed = 'none';
  let index = 0;
  while (index < args.length) {
    const argument = args[index] ?? '';
    index += 1;
    if (argument === '--') return doubleDashProblem;
    if (isFlag(argument)) {
      const flag = argument.startsWith('--') ? readLongFlag(argument) : readShortFlags(argument);
      if (flag.problem !== null) return flag.problem;
      valuesAllowed = flag.valuesAfter;
    } else if (valuesAllowed === 'none') {
      return firstPromptProblem(argument);
    } else if (valuesAllowed === 'one') {
      valuesAllowed = 'none';
    }
  }
  return null;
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
  }
  return structureProblem(args);
}

export function parseClaudeArguments(text: string): ClaudeArgumentsReading {
  const reading = splitClaudeArguments(text);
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
