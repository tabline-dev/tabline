import { describe, expect, it } from 'vitest';
import {
  claudeArgumentLimits,
  claudeArgumentsProblem,
  formatClaudeArguments,
  parseClaudeArguments,
} from '../src/claude-arguments.ts';

function argsOf(text: string): string[] {
  const reading = parseClaudeArguments(text);
  if (!reading.ok) throw new Error(reading.error);
  return reading.args;
}

function errorOf(text: string): string {
  const reading = parseClaudeArguments(text);
  if (reading.ok) throw new Error(`parsed ${JSON.stringify(reading.args)}`);
  return reading.error;
}

describe('parseClaudeArguments', () => {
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

  it('refuses the arguments the board manages itself', () => {
    expect(errorOf('--resume abc')).toBe(
      'The board resumes and continues sessions itself; remove --resume',
    );
    expect(errorOf('-c')).toBe('The board resumes and continues sessions itself; remove -c');
    expect(errorOf('--model opus --session-id=x')).toBe(
      'The board resumes and continues sessions itself; remove --session-id',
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
    '--resume',
    '-r',
    '--continue',
    '-c',
    '--session-id',
    '--resume=abc',
    '--session-id=abc',
  ])('refuses %s', (argument) => {
    expect(claudeArgumentsProblem(['--model', 'opus', argument])).toMatch(/^The board resumes/);
  });

  it('refuses more arguments than the limit', () => {
    expect(
      claudeArgumentsProblem(Array.from({ length: claudeArgumentLimits.count + 1 }, () => 'x')),
    ).toBe('Give at most 64 Claude arguments');
    expect(
      claudeArgumentsProblem(Array.from({ length: claudeArgumentLimits.count }, () => 'x')),
    ).toBeNull();
  });

  it('refuses an argument longer than the limit', () => {
    expect(claudeArgumentsProblem(['x'.repeat(claudeArgumentLimits.length + 1)])).toBe(
      'Each Claude argument must be at most 4096 characters',
    );
    expect(claudeArgumentsProblem(['x'.repeat(claudeArgumentLimits.length)])).toBeNull();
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
    expect(claudeArgumentsProblem([String.raw`a\;`])).toBe(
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
    [['', ' ', '\t', "''", '""', '\\']],
    [['--model', 'opus', '--permission-mode', 'plan']],
  ])('reads back to the same arguments: %j', (args) => {
    expect(argsOf(formatClaudeArguments(args))).toEqual(args);
  });
});
