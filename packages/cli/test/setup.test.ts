import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Io } from '../src/io.ts';
import { runSetup, type SetupQuestion } from '../src/setup/setup.ts';
import { createSandbox } from './sandbox.ts';

interface NewMachine {
  readonly programs: readonly string[];
  readonly platform?: NodeJS.Platform;
  readonly isRoot?: boolean;
  readonly interactive?: boolean;
  readonly answer?: string;
  readonly settings?: object;
  readonly installsTmux?: boolean;
  readonly installedPlugins?: readonly string[];
}

function newMachine(options: NewMachine) {
  const { root, home } = createSandbox();
  const bin = join(root, 'bin');
  const claudeFolder = join(root, '.claude');
  const calls = join(root, 'calls.log');
  mkdirSync(bin);
  mkdirSync(join(claudeFolder, 'plugins'), { recursive: true });
  writeFileSync(calls, '');
  const settings = join(claudeFolder, 'settings.json');
  if (options.settings !== undefined) writeFileSync(settings, JSON.stringify(options.settings));
  const plugins = join(claudeFolder, 'plugins', 'installed_plugins.json');
  if (options.installedPlugins !== undefined) {
    const installed = Object.fromEntries(options.installedPlugins.map((id) => [id, [{}]]));
    writeFileSync(plugins, JSON.stringify({ plugins: installed }));
  }
  const makeTmux = `case "$*" in *tmux*) printf "#!/bin/sh\\n" > "${bin}/tmux"; /bin/chmod 755 "${bin}/tmux";; esac`;
  const scripts: Readonly<Record<string, string>> = {
    sudo: 'exec "$@"',
    'apt-get': options.installsTmux === false ? 'exit 100' : makeTmux,
    brew: makeTmux,
    claude: `case "$*" in "plugin install "*) echo '{"plugins":{"tabline@tabline":[{}]}}' > "${plugins}";; esac`,
  };
  for (const program of options.programs) {
    const path = join(bin, program);
    writeFileSync(
      path,
      `#!/bin/sh\necho "${program} $*" >> "${calls}"\n${scripts[program] ?? ''}\n`,
    );
    chmodSync(path, 0o755);
  }
  const out: string[] = [];
  const err: string[] = [];
  const questions: string[] = [];
  const env = { PATH: bin, HOME: root, TABLINE_HOME: home };
  const io: Io = {
    argv: [],
    env,
    cwd: root,
    interactive: options.interactive ?? true,
    ask: (question) => {
      questions.push(question);
      return Promise.resolve(options.answer ?? '');
    },
    readStdin: () => Promise.resolve(''),
    readSecret: () => Promise.resolve(''),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    untilStopped: () => Promise.resolve(),
  };
  return {
    questions,
    settings,
    bin,
    setUp: async (question: SetupQuestion = 'unless-declined') => {
      out.length = 0;
      err.length = 0;
      await runSetup(io, question, {
        platform: options.platform ?? 'linux',
        env,
        isRoot: options.isRoot ?? false,
      });
      return { out: out.join('\n'), err: err.join('\n') };
    },
    calls: () => readFileSync(calls, 'utf8').split('\n').filter(Boolean),
  };
}

function statusLineIn(settings: string): unknown {
  if (!existsSync(settings)) return undefined;
  return (JSON.parse(readFileSync(settings, 'utf8')) as { readonly statusLine?: unknown })
    .statusLine;
}

describe('the first start', () => {
  it('asks once, then installs tmux, the plugin and the status line', async () => {
    const machine = newMachine({ programs: ['sudo', 'apt-get', 'claude'] });
    const { out, err } = await machine.setUp();
    expect(machine.questions).toHaveLength(1);
    expect(out).toContain('sudo apt-get update && sudo apt-get install -y tmux');
    expect(err).toBe('');
    expect(machine.calls().filter((call) => !call.startsWith('sudo'))).toEqual([
      'apt-get update',
      'apt-get install -y tmux',
      expect.stringMatching(/^claude plugin marketplace add \//),
      'claude plugin install tabline@tabline',
    ]);
    expect(statusLineIn(machine.settings)).toMatchObject({ type: 'command' });
  });

  it('says and asks nothing once everything is in place', async () => {
    const machine = newMachine({ programs: ['sudo', 'apt-get', 'claude'] });
    await machine.setUp();
    expect(await machine.setUp()).toEqual({ out: '', err: '' });
    expect(machine.questions).toHaveLength(1);
  });

  it('changes nothing on a refusal and asks again only when told to', async () => {
    const machine = newMachine({ programs: ['sudo', 'apt-get', 'claude'], answer: 'n' });
    await machine.setUp();
    expect(machine.calls()).toEqual([]);
    expect(statusLineIn(machine.settings)).toBeUndefined();
    expect((await machine.setUp()).out).toContain('tabline setup');
    expect(machine.questions).toHaveLength(1);
    await machine.setUp('always');
    expect(machine.questions).toHaveLength(2);
  });

  it('only prints the commands when nobody can answer', async () => {
    const machine = newMachine({ programs: ['sudo', 'apt-get', 'claude'], interactive: false });
    const { out } = await machine.setUp();
    expect(out).toContain('sudo apt-get install -y tmux');
    expect(out).toContain('claude plugin install tabline@tabline');
    expect(machine.questions).toEqual([]);
    expect(machine.calls()).toEqual([]);
  });

  it('keeps a status line the user already has', async () => {
    const statusLine = { type: 'command', command: 'mine' };
    const machine = newMachine({ programs: ['tmux', 'claude'], settings: { statusLine } });
    expect((await machine.setUp()).out).not.toContain('status line');
    expect(statusLineIn(machine.settings)).toEqual(statusLine);
  });

  it('installs tmux without sudo as root and with Homebrew on a Mac', async () => {
    const asRoot = newMachine({ programs: ['apt-get', 'claude'], isRoot: true });
    expect((await asRoot.setUp()).out).toContain(': apt-get update && apt-get install -y tmux');
    const mac = newMachine({ programs: ['brew', 'claude'], platform: 'darwin' });
    expect((await mac.setUp()).out).toContain(': brew install tmux');
    expect(existsSync(join(mac.bin, 'tmux'))).toBe(true);
  });

  it('explains how to get tmux where it cannot install it', async () => {
    const mac = newMachine({ programs: ['claude'], platform: 'darwin' });
    expect((await mac.setUp()).out).toContain('https://brew.sh');
    const noSudo = newMachine({ programs: ['apt-get', 'claude'] });
    expect((await noSudo.setUp()).out).toContain('package manager');
    expect(noSudo.calls()).not.toContain('apt-get update');
  });

  it('sends a Windows user to WSL and changes nothing', async () => {
    const machine = newMachine({ programs: ['claude'], platform: 'win32' });
    expect((await machine.setUp()).out).toContain('WSL');
    expect(machine.questions).toEqual([]);
    expect(machine.calls()).toEqual([]);
  });

  it('goes on with the rest when tmux could not be installed', async () => {
    const machine = newMachine({ programs: ['sudo', 'apt-get', 'claude'], installsTmux: false });
    const { out, err } = await machine.setUp();
    expect(err).toContain('tmux was not installed');
    expect(out).toContain('plugin installed');
  });

  it('replaces the plugin installed under its old name tracker with the one named tabline', async () => {
    const machine = newMachine({
      programs: ['tmux', 'claude'],
      installedPlugins: ['tracker@tracker'],
    });
    const { out, err } = await machine.setUp();
    expect(out).toContain('replace its Claude Code plugin tracker with tabline');
    expect(err).toBe('');
    expect(machine.calls()).toEqual([
      'claude plugin uninstall tracker@tracker',
      'claude plugin marketplace remove tracker',
      expect.stringMatching(/^claude plugin marketplace add \//),
      'claude plugin install tabline@tabline',
    ]);
  });

  it('prints the commands that replace the old plugin when nobody can answer', async () => {
    const machine = newMachine({
      programs: ['tmux', 'claude'],
      installedPlugins: ['tracker@tracker'],
      interactive: false,
    });
    expect((await machine.setUp()).out).toContain(
      'claude plugin uninstall tracker@tracker && claude plugin marketplace remove tracker && claude plugin marketplace add',
    );
    expect(machine.calls()).toEqual([]);
  });

  it('points at the Claude Code guide and leaves its settings alone while it is missing', async () => {
    const machine = newMachine({ programs: ['tmux'] });
    expect((await machine.setUp()).out).toContain('https://code.claude.com/docs/en/setup');
    expect(machine.questions).toEqual([]);
    expect(existsSync(machine.settings)).toBe(false);
  });
});
