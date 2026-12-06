import { describe, expect, it } from 'vitest';
import {
  claudeArgumentLimits,
  claudeArgumentsProblem,
  formatClaudeArguments,
  parseClaudeArguments,
  splitClaudeArguments,
} from '../src/claude-arguments.ts';

function argsOf(text: string): string[] {
  const reading = splitClaudeArguments(text);
  if (!reading.ok) throw new Error(reading.error);
  return reading.args;
}

function errorOf(text: string): string {
  const reading = splitClaudeArguments(text);
  if (reading.ok) throw new Error(`parsed ${JSON.stringify(reading.args)}`);
  return reading.error;
}

describe('splitClaudeArguments', () => {
  it('gives no arguments for empty or blank text', () => {
    expect(argsOf('')).toEqual([]);
    expect(argsOf('   \t ')).toEqual([]);
  });

  it('splits on runs of spaces and tabs', () => {
    expect(argsOf('  --model opus\t --permission-mode   plan ')).toEqual([
      '--model',
      'opus',
      '--permission-mode',
      'plan',
    ]);
  });

  it('keeps text in single quotes as one literal argument', () => {
    expect(argsOf(String.raw`--append-system-prompt 'Be "brief" \n $HOME'`)).toEqual([
      '--append-system-prompt',
      String.raw`Be "brief" \n $HOME`,
    ]);
  });

  it('groups text in double quotes and lets a backslash escape a quote or a backslash there', () => {
    expect(argsOf(String.raw`"say \"hi\" to C:\\dir and \n"`)).toEqual([
      String.raw`say "hi" to C:\dir and \n`,
    ]);
  });

  it('joins quoted and bare parts that touch into one argument', () => {
    expect(argsOf(`--name='my app'"'s"x`)).toEqual(["--name=my app'sx"]);
  });

  it('lets a backslash outside quotes escape the next character', () => {
    expect(argsOf(String.raw`one\ arg \"quoted\" back\\slash`)).toEqual([
      'one arg',
      '"quoted"',
      String.raw`back\slash`,
    ]);
  });

  it('keeps empty quotes as an empty argument', () => {
    expect(argsOf(`--x '' ""`)).toEqual(['--x', '', '']);
  });

  it('refuses an unclosed single quote', () => {
    expect(errorOf(`--model 'opus`)).toBe('Close the single quote');
  });

  it('refuses an unclosed double quote', () => {
    expect(errorOf(`--model "opus`)).toBe('Close the double quote');
  });

  it('refuses a trailing lone backslash', () => {
    expect(errorOf('--model opus\\')).toBe('The arguments end in a lone backslash');
  });
});

describe('parseClaudeArguments', () => {
  function parsedError(text: string): string | null {
    const reading = parseClaudeArguments(text);
    return reading.ok ? null : reading.error;
  }

  it('gives the arguments of text that splits and passes the checks', () => {
    expect(parseClaudeArguments(`--model opus --append-system-prompt 'Be brief'`)).toEqual({
      ok: true,
      args: ['--model', 'opus', '--append-system-prompt', 'Be brief'],
    });
  });

  it('reports a splitting error before the checks', () => {
    expect(parsedError(`'abc`)).toBe('Close the single quote');
  });

  it('refuses the arguments the board manages itself', () => {
    expect(parsedError('--resume abc')).toBe(
      'The board resumes and continues sessions itself; remove --resume',
    );
    expect(parsedError('-c')).toBe('The board resumes and continues sessions itself; remove -c');
    expect(parsedError('--model opus --session-id=x')).toBe(
      'The board resumes and continues sessions itself; remove --session-id',
    );
  });

  it('refuses a first prompt', () => {
    expect(parsedError('"fix the login bug"')).toBe(
      'A first prompt belongs in the session, not its launch arguments; remove "fix the login bug"',
    );
  });
});

describe('claudeArgumentsProblem', () => {
  it('accepts ordinary arguments, the Telegram channel included', () => {
    expect(
      claudeArgumentsProblem(['--model', 'opus', '--channels', 'plugin:telegram@x']),
    ).toBeNull();
  });

  it.each([
    ['--resume', '--resume'],
    ['-r', '-r'],
    ['--continue', '--continue'],
    ['-c', '-c'],
    ['--session-id', '--session-id'],
    ['--fork-session', '--fork-session'],
    ['--resume=abc', '--resume'],
    ['--resume=', '--resume'],
    ['--continue=1', '--continue'],
    ['--session-id=abc', '--session-id'],
    ['--session-id=', '--session-id'],
    ['--fork-session=true', '--fork-session'],
    ['-rc', '-rc'],
    ['-cr', '-cr'],
    ['-cp', '-cp'],
    ['--from-pr', '--from-pr'],
    ['--from-pr=12', '--from-pr'],
    ['-rabc123', '-rabc123'],
    ['-r=x', '-r=x'],
    ['-c=1', '-c=1'],
  ])('refuses %s as a flag the board manages', (argument, named) => {
    expect(claudeArgumentsProblem(['--model', 'opus', argument])).toBe(
      `The board resumes and continues sessions itself; remove ${named}`,
    );
  });

  it.each([
    ['-p', '-p'],
    ['--print', '--print'],
    ['--print=true', '--print'],
    ['-p=1', '-p=1'],
    ['-pc', '-pc'],
  ])('refuses %s as print mode', (argument, named) => {
    expect(claudeArgumentsProblem(['--verbose', argument])).toBe(
      `Print mode answers once and exits, so a board session cannot use it; remove ${named}`,
    );
  });

  it.each([
    ['a prompt alone', ['fix the login bug'], 'fix the login bug'],
    ['a prompt after a flag that takes no value', ['--verbose', 'fix it'], 'fix it'],
    ['a second value of a flag that takes one', ['--model', 'opus', 'fix it'], 'fix it'],
    ['a prompt after an inline value', ['--model=opus', 'fix it'], 'fix it'],
    ['a prompt after a short flag with its value attached', ['-d=api', 'fix it'], 'fix it'],
    ['an empty first argument', [''], ''],
    ['a lone dash', ['-'], '-'],
  ])('refuses %s as a first prompt', (_name, args, prompt) => {
    expect(claudeArgumentsProblem(args)).toBe(
      `A first prompt belongs in the session, not its launch arguments; remove "${prompt}"`,
    );
  });

  it.each([
    ['-v', '-v'],
    ['--version', '--version'],
    ['-h', '-h'],
    ['--help', '--help'],
    ['--help=x', '--help'],
  ])('refuses %s as a flag that makes claude exit at once', (argument, named) => {
    expect(claudeArgumentsProblem(['--verbose', argument])).toBe(
      `Claude only prints and exits with ${named}, so a board session cannot use it; remove ${named}`,
    );
  });

  it.each([
    ['at the start', ['--']],
    ['at the end', ['--model', 'opus', '--']],
    ['before a prompt', ['--model', 'opus', '--', 'fix it']],
  ])('refuses a double dash %s, since the board adds flags after the arguments', (_where, args) => {
    expect(claudeArgumentsProblem(args)).toBe(
      'The board adds its own flags after these, so -- cannot end them; remove --',
    );
  });

  it.each([
    [['--add-dir', '/a', '/b', '--channels', 'plugin:x', 'plugin:y']],
    [['--model', 'opus', '--permission-mode', 'plan', '--verbose']],
    [['--some-new-flag', 'value', 'another']],
    [['--model', '']],
    [['-d', 'api']],
    [['-dapi']],
    [['-dcache', '--verbose']],
    [['-dp']],
    [['-d', 'api', '--model', 'opus']],
  ])('accepts flags with their values: %j', (args) => {
    expect(claudeArgumentsProblem(args)).toBeNull();
  });

  it('refuses more arguments than the limit', () => {
    expect(
      claudeArgumentsProblem(Array.from({ length: claudeArgumentLimits.count + 1 }, () => '-x')),
    ).toBe('Give at most 64 Claude arguments');
    expect(
      claudeArgumentsProblem(Array.from({ length: claudeArgumentLimits.count }, () => '-x')),
    ).toBeNull();
  });

  it('refuses an argument longer than the limit', () => {
    expect(claudeArgumentsProblem(['--x', 'x'.repeat(claudeArgumentLimits.length + 1)])).toBe(
      'Each Claude argument must be at most 4096 characters',
    );
    expect(claudeArgumentsProblem(['--x', 'x'.repeat(claudeArgumentLimits.length)])).toBeNull();
  });

  it.each([
    ['a line break', 'a\nb'],
    ['a carriage return', 'a\rb'],
    ['a NUL character', 'a\u0000b'],
  ])('refuses an argument with %s', (_name, argument) => {
    expect(claudeArgumentsProblem([argument])).toBe(
      'A Claude argument cannot contain a line break or a NUL character',
    );
  });

  it('refuses an argument tmux cannot pass', () => {
    expect(claudeArgumentsProblem(['--x', String.raw`a\;`])).toBe(
      'A Claude argument cannot end in a backslash and a semicolon',
    );
  });
});

describe('formatClaudeArguments', () => {
  it('writes plain arguments bare', () => {
    expect(formatClaudeArguments(['--model', 'opus', 'plugin:telegram@x', 'a=b,c/d'])).toBe(
      '--model opus plugin:telegram@x a=b,c/d',
    );
  });

  it('quotes arguments a reader would split or expand', () => {
    expect(formatClaudeArguments(['two words', '', "it's"])).toBe(`'two words' '' 'it'\\''s'`);
  });

  it.each([
    [['--append-system-prompt', `Say "hi"; $(rm -rf /) \`x\` it's \\ done`]],
    [['--x', '', ' ', '\t', "''", '""', '\\']],
    [['--model', 'opus', '--permission-mode', 'plan']],
  ])('reads back to the same arguments: %j', (args) => {
    expect(argsOf(formatClaudeArguments(args))).toEqual(args);
  });
});
