import { describe, expect, it } from 'vitest';
import { launchArgsFromCommandLine } from '../src/claude-launch-args.ts';

const id = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

describe('launchArgsFromCommandLine', () => {
  it.each([
    [
      'the Telegram channel, without the resume',
      ['claude', '--channels', 'plugin:telegram@claude-plugins-official', '--resume', id],
      ['--channels', 'plugin:telegram@claude-plugins-official'],
    ],
    [
      'a model and a flag of a Claude run by node',
      [
        'node',
        '/usr/lib/node_modules/.bin/claude',
        '--model',
        'opus',
        '--dangerously-skip-permissions',
      ],
      ['--model', 'opus', '--dangerously-skip-permissions'],
    ],
    [
      'a value written with =',
      ['claude', '--model=opus', '--verbose'],
      ['--model=opus', '--verbose'],
    ],
    [
      'every value flag of the table',
      [
        'claude',
        '--permission-mode',
        'plan',
        '--add-dir',
        '/work/lib',
        '--settings',
        's.json',
        '--mcp-config',
        'm.json',
        '--append-system-prompt',
        'be brief',
        '--fallback-model',
        'sonnet',
      ],
      [
        '--permission-mode',
        'plan',
        '--add-dir',
        '/work/lib',
        '--settings',
        's.json',
        '--mcp-config',
        'm.json',
        '--append-system-prompt',
        'be brief',
        '--fallback-model',
        'sonnet',
      ],
    ],
    ['nothing at all', ['claude'], []],
    ['only session flags', ['claude', '-r', id, '--session-id', id, '--fork-session', '-c'], []],
    ['a resume with no id', ['claude', '--resume', '--verbose'], ['--verbose']],
    ['a resume written with =', ['claude', `--resume=${id}`, '--continue'], []],
  ])('keeps %s', (_name, commandLine, expected) => {
    expect(launchArgsFromCommandLine(commandLine)).toEqual(expected);
  });

  it.each([
    ['a prompt', ['claude', 'fix the bug']],
    ['a prompt after a known flag', ['claude', '--model', 'opus', 'fix it']],
    ['an unknown flag', ['claude', '--chrome']],
    ['print mode', ['claude', '-p', 'hi']],
    ['a value flag with no value', ['claude', '--channels']],
    ['a value flag followed by another flag', ['claude', '--model', '--verbose']],
    ['a value tmux cannot pass', ['claude', '--append-system-prompt', 'stop;']],
    ['a program that is not Claude', ['bash', '--verbose']],
  ])('stores nothing for %s', (_name, commandLine) => {
    expect(launchArgsFromCommandLine(commandLine)).toBeNull();
  });

  it('leaves out the arguments a launch profile added once, keeping a repeat the board added', () => {
    const profileArgs = ['--channels', 'plugin:telegram@official', '--unknown-to-board'];
    expect(
      launchArgsFromCommandLine(
        [
          'claude',
          '--channels',
          'plugin:telegram@official',
          '--unknown-to-board',
          '--resume',
          id,
          '--model',
          'opus',
        ],
        profileArgs,
      ),
    ).toEqual(['--model', 'opus']);
    expect(launchArgsFromCommandLine(['claude', '--verbose', '--verbose'], ['--verbose'])).toEqual([
      '--verbose',
    ]);
  });
});
