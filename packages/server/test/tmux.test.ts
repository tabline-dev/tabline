import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node-pty';
import { describe, expect, it } from 'vitest';
import {
  attachArgs,
  closeLongDeadBoardSessions,
  createTmux,
  exactTarget,
  FolderMissing,
  hideStatusLine,
  isTmuxTarget,
  type Launch,
  LaunchFailure,
  launchSession,
  launchSessionAsync,
  listPanesAsync,
  liveTargets,
  liveTargetsAsync,
  ProgramExitedAtOnce,
  paneOfSessionAsync,
  type Tmux,
  tmuxArgument,
  tmuxAt,
  tmuxAvailable,
  tmuxAvailableCached,
  UnsafeTmuxArgument,
  withoutOuterSession,
} from '../src/tmux.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, startDeadSession, waitFor } from './tmux-harness.ts';

describe('withoutOuterSession', () => {
  it('leaves out the tmux pane, Claude session and tracker card of the shell the board runs in', () => {
    expect(
      withoutOuterSession({
        PATH: '/usr/bin',
        TABLINE_HOME: '/home/me/.tabline',
        TMUX: '/tmp/tmux-1000/default,123,0',
        TMUX_PANE: '%10',
        CLAUDE_PID: '4242',
        CLAUDE_CODE_SESSION_ID: 'session-a',
        TABLINE_CARD_ID: '3',
        TABLINE_SESSION_ID: 'session-a',
        TABLINE_CLAUDE_ARGS: '["--channels","x"]',
        CLAUDE_ENV_FILE: '/tmp/claude-env',
      }),
    ).toEqual({ PATH: '/usr/bin', TABLINE_HOME: '/home/me/.tabline' });
  });
});

describe('isTmuxTarget', () => {
  it.each(['%0', '%12', 'tabline-0a1b2c3d'])('accepts %s', (target) => {
    expect(isTmuxTarget(target)).toBe(true);
  });

  it.each([
    '',
    '%',
    '%1a',
    'tabline-0A1B2C3D',
    'tabline-0a1b2c3',
    '-t',
    'main',
    'tabline-0a1b2c3d;x',
  ])('refuses %j', (target) => {
    expect(isTmuxTarget(target)).toBe(false);
  });
});

describe('tmuxAvailableCached', () => {
  it('probes tmux once per environment and remembers the answer', () => {
    const env: NodeJS.ProcessEnv = { PATH: '/nonexistent' };
    expect(tmuxAvailableCached(env)).toBe(false);
    env['PATH'] = process.env['PATH'];
    expect(tmuxAvailableCached(env)).toBe(false);
    expect(tmuxAvailable(env)).toBe(tmuxAvailable());
  });
});

describe('createTmux socketPath', () => {
  const uid = String(process.getuid?.() ?? 0);

  it('is the default socket under /tmp without configuration', () => {
    expect(createTmux({}).socketPath).toBe(`/tmp/tmux-${uid}/default`);
  });

  it('follows TABLINE_TMUX_SOCKET and TMUX_TMPDIR', () => {
    const env = { TABLINE_TMUX_SOCKET: 'work', TMUX_TMPDIR: '/var/tmp' };
    expect(createTmux(env).socketPath).toBe(`/var/tmp/tmux-${uid}/work`);
  });
});

describe('tmuxAt', () => {
  it('talks to the given socket file', () => {
    const tmux = tmuxAt({}, '/run/work.sock');
    expect(tmux.baseArgs).toEqual(['-S', '/run/work.sock']);
    expect(tmux.socketPath).toBe('/run/work.sock');
  });

  it.skipIf(!tmuxAvailable())('sees the panes of the server behind a named socket', () => {
    const { tmux, env } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d', '--', 'sleep', '30']);
    expect(liveTargets(tmuxAt(env, tmux.socketPath))).toEqual(liveTargets(tmux));
    expect(liveTargets(tmuxAt(env, tmux.socketPath))?.targets.has('tabline-0a1b2c3d')).toBe(true);
  });
});

describe('attachArgs', () => {
  it('attaches to a session name exactly through the tmux base arguments', () => {
    const tmux = tmuxAt({}, '/run/work.sock');
    expect(attachArgs(tmux, 'tabline-0a1b2c3d')).toEqual([
      '-S',
      '/run/work.sock',
      'attach-session',
      '-t',
      '=tabline-0a1b2c3d',
    ]);
  });

  it('attaches to a pane id as it is', () => {
    expect(attachArgs(tmuxAt({}, '/run/work.sock'), '%4').slice(-2)).toEqual(['-t', '%4']);
  });

  it('escapes a trailing semicolon in the socket path', () => {
    expect(attachArgs(tmuxAt({}, '/run/a;'), '%4').slice(0, 2)).toEqual(['-S', '/run/a\\;']);
  });
});

describe('exactTarget', () => {
  it('pins a session name to an exact match', () => {
    expect(exactTarget('tabline-0a1b2c3d')).toBe('=tabline-0a1b2c3d');
  });

  it('leaves a pane id unchanged', () => {
    expect(exactTarget('%12')).toBe('%12');
  });
});

describe.skipIf(!tmuxAvailable())('launchSession', () => {
  it('runs a program whose folder name contains a space with no arguments', async () => {
    const cwd = tempFolder('tabline-run-');
    const out = join(cwd, 'seen');
    const claude = fakeClaude(`echo ran > "${out}"; sleep 30`, 'with space');
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    launchSession(
      tmux,
      { cwd, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
      env,
    );
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe('ran');
  });

  it('explains a program that exits at once instead of failing on tmux setup', async () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exit 1') });
    let name = '';
    try {
      name = launchSession(
        tmux,
        { cwd: tmpdir(), cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
        env,
      );
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/exited as soon as it started$/);
    }
    await waitFor(() => name === '' || !(liveTargets(tmux)?.targets.has(name) ?? false));
  });

  it('passes arguments ending in a semicolon to the program instead of running them as tmux commands', async () => {
    const folder = tempFolder('tabline-semi-');
    const out = join(folder, 'args');
    const pwned = join(folder, 'pwned');
    const claude = fakeClaude(`for a in "$@"; do printf '[%s]' "$a"; done > "${out}"; sleep 30`);
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    launchSession(
      tmux,
      {
        cwd: folder,
        cardId: null,
        resume: 'x;',
        claudeArgs: ['run-shell', `touch ${pwned}`, 'y;'],
        keepExitedPane: false,
      },
      env,
    );
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8')).toBe(`[--resume][x;][run-shell][touch ${pwned}][y;]`);
    expect(existsSync(pwned)).toBe(false);
  });

  it('does not list a user session whose name merely ends with a tracker name', () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'x tabline-0a1b2c3d', '--', 'sleep', '30']);
    expect(liveTargets(tmux)?.targets.has('tabline-0a1b2c3d')).toBe(false);
  });

  it('starts the program in a named tmux session in the given folder with the card id', async () => {
    const cwd = tempFolder('tabline-run-');
    const out = join(cwd, 'seen');
    const claude = fakeClaude(`echo "$PWD $TABLINE_CARD_ID $*" > "${out}"; sleep 30`);
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    const name = launchSession(
      tmux,
      { cwd, cardId: 7, resume: 'abc', claudeArgs: ['--model', 'x'], keepExitedPane: false },
      env,
    );
    expect(name).toMatch(/^tabline-[0-9a-f]{8}$/);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`${cwd} 7 --resume abc --model x`);
    expect(tmux.run(['show-options', '-t', name, '-v', 'window-size']).trim()).toBe('latest');
  });

  it('hands the program only its own Claude arguments as TABLINE_CLAUDE_ARGS, never the resume', async () => {
    const cwd = tempFolder('tabline-run-');
    const out = join(cwd, 'seen');
    const claude = fakeClaude(`printf '%s' "$TABLINE_CLAUDE_ARGS" > "${out}"; sleep 30`);
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    launchSession(
      tmux,
      {
        cwd,
        cardId: null,
        resume: 'abc',
        claudeArgs: ['--channels', 'a b;', '#{pid}'],
        keepExitedPane: false,
      },
      env,
    );
    await waitFor(() => existsSync(out) && readFileSync(out, 'utf8') !== '');
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(['--channels', 'a b;', '#{pid}']);
  });

  const proxyVariables = new Set([
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'https_proxy',
    'http_proxy',
    'NO_PROXY',
    'no_proxy',
    'ALL_PROXY',
    'all_proxy',
  ]);

  async function proxyVariablesSeen(proxy: Launch['proxy']): Promise<Record<string, string>> {
    const cwd = tempFolder('tabline-run-');
    const out = join(cwd, 'seen');
    const claude = fakeClaude(`env > "${out}.part"; mv "${out}.part" "${out}"; sleep 30`);
    const { tmux, env } = privateTmux({
      TABLINE_CLAUDE: claude,
      HTTPS_PROXY: 'http://outer.lan:1',
      HTTP_PROXY: undefined,
      https_proxy: undefined,
      http_proxy: 'http://outer.lan:1',
      NO_PROXY: 'outer.lan',
      no_proxy: undefined,
      ALL_PROXY: 'socks5://outer.lan:2',
      all_proxy: undefined,
    });
    launchSession(
      tmux,
      {
        cwd,
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: false,
        ...(proxy === undefined ? {} : { proxy }),
      },
      env,
    );
    await waitFor(() => existsSync(out));
    return Object.fromEntries(
      readFileSync(out, 'utf8')
        .split('\n')
        .map((line): [string, string] => [
          line.slice(0, line.indexOf('=')),
          line.slice(line.indexOf('=') + 1),
        ])
        .filter(([name]) => proxyVariables.has(name)),
    );
  }

  it('hands Claude the proxy of the launch in every proxy variable', async () => {
    const url = 'http://ada:secret@proxy.lan:3128';
    expect(
      await proxyVariablesSeen({
        kind: 'through',
        proxy: { url, noProxy: 'localhost,127.0.0.1' },
      }),
    ).toEqual({
      HTTPS_PROXY: url,
      HTTP_PROXY: url,
      https_proxy: url,
      http_proxy: url,
      NO_PROXY: 'localhost,127.0.0.1',
      no_proxy: 'localhost,127.0.0.1',
      ALL_PROXY: '',
      all_proxy: '',
    });
  });

  it('empties the no proxy hosts of the board when the proxy names none', async () => {
    const seen = await proxyVariablesSeen({
      kind: 'through',
      proxy: { url: 'http://proxy.lan:3128', noProxy: '' },
    });
    expect(seen).toEqual({
      HTTPS_PROXY: 'http://proxy.lan:3128',
      HTTP_PROXY: 'http://proxy.lan:3128',
      https_proxy: 'http://proxy.lan:3128',
      http_proxy: 'http://proxy.lan:3128',
      NO_PROXY: '',
      no_proxy: '',
      ALL_PROXY: '',
      all_proxy: '',
    });
  });

  it('empties every proxy variable but the no proxy hosts when the proxy is off', async () => {
    expect(await proxyVariablesSeen({ kind: 'off' })).toEqual({
      HTTPS_PROXY: '',
      HTTP_PROXY: '',
      https_proxy: '',
      http_proxy: '',
      ALL_PROXY: '',
      all_proxy: '',
      NO_PROXY: 'outer.lan',
    });
  });

  it('keeps the proxy password out of the error when tmux refuses the launch', () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const launch: Launch = {
      cwd: tmpdir(),
      cardId: null,
      resume: null,
      claudeArgs: [],
      keepExitedPane: false,
      name: 'tabline-0a0b0c0d',
      proxy: { kind: 'through', proxy: { url: 'http://ada:secret@proxy.lan:3128', noProxy: '' } },
    };
    launchSession(tmux, launch, env);
    let refusal: unknown = null;
    try {
      launchSession(tmux, launch, env);
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(Error);
    const shown = `${(refusal as Error).message}\n${(refusal as Error).stack ?? ''}`;
    expect(shown).toContain('new-session');
    expect(shown).toContain('http://ada:••••@proxy.lan:3128');
    expect(shown).not.toContain('secret');
  });

  it('passes the proxy of the board environment on when the launch sets none', async () => {
    const inherited = {
      HTTPS_PROXY: 'http://outer.lan:1',
      http_proxy: 'http://outer.lan:1',
      NO_PROXY: 'outer.lan',
      ALL_PROXY: 'socks5://outer.lan:2',
    };
    expect(await proxyVariablesSeen(undefined)).toEqual(inherited);
    expect(await proxyVariablesSeen({ kind: 'inherit' })).toEqual(inherited);
  });

  it('sets no remain-on-exit on a session launched without keeping its pane, so it closes on exit', () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const name = launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-cwd-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: false,
      },
      env,
    );
    expect(tmux.run(['show-options', '-w', '-t', `=${name}:`, '-v', 'remain-on-exit']).trim()).toBe(
      '',
    );
  });

  it('keeps the pane of a session launched to keep it once its program exited, so it can be resumed', async () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 0.3') });
    const name = launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-cwd-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: true,
      },
      env,
    );
    expect(tmux.run(['show-options', '-w', '-t', `=${name}:`, '-v', 'remain-on-exit']).trim()).toBe(
      'on',
    );
    const paneDead = () =>
      tmux.run(['display-message', '-p', '-t', `=${name}:`, '#{pane_dead}']).trim();
    await waitFor(() => paneDead() === '1');
    expect(liveTargets(tmux)?.targets.has(name)).toBe(false);
    expect(await listPanesAsync(tmux)).toEqual([]);
  });

  it('leaves remain-on-exit of the tmux server and its other sessions alone', () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    tmux.run(['new-session', '-d', '-s', 'work', 'sleep 30']);
    launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-cwd-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: true,
      },
      env,
    );
    expect(tmux.run(['show-options', '-gw', '-v', 'remain-on-exit']).trim()).toBe('off');
    expect(tmux.run(['show-options', '-w', '-t', 'work:', '-v', 'remain-on-exit']).trim()).toBe('');
  });

  it('hides the tmux status line of a session it launches', () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const name = launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-cwd-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: false,
      },
      env,
    );
    expect(tmux.run(['show-options', '-t', name, '-v', 'status']).trim()).toBe('off');
  });

  it('hides the status line of a session started before that rule', async () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const name = launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-cwd-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: false,
      },
      env,
    );
    tmux.run(['set-option', '-t', name, 'status', 'on']);
    await hideStatusLine(tmux, name);
    expect(tmux.run(['show-options', '-t', name, '-v', 'status']).trim()).toBe('off');
  });

  it('hides the status line of a board session attached by its pane id', async () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const name = launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-cwd-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: false,
      },
      env,
    );
    tmux.run(['set-option', '-t', name, 'status', 'on']);
    const paneId = tmux.run(['display-message', '-p', '-t', `=${name}:`, '#{pane_id}']).trim();
    await hideStatusLine(tmux, paneId);
    expect(tmux.run(['show-options', '-t', name, '-v', 'status']).trim()).toBe('off');
  });

  it('leaves the status line of a tmux session the board did not name', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'work', 'sleep 30']);
    tmux.run(['set-option', '-t', 'work', 'status', 'on']);
    const paneId = tmux.run(['display-message', '-p', '-t', 'work:', '#{pane_id}']).trim();
    await hideStatusLine(tmux, paneId);
    await hideStatusLine(tmux, 'work');
    expect(tmux.run(['show-options', '-t', 'work', '-v', 'status']).trim()).toBe('on');
  });

  it('lists the panes and session names that are alive', () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const name = launchSession(
      tmux,
      { cwd: tmpdir(), cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
      env,
    );
    const targets = liveTargets(tmux)?.targets;
    expect(targets?.has(name)).toBe(true);
    expect([...(targets ?? [])].some((target) => /^%\d+$/.test(target))).toBe(true);
  });

  it('sees no targets when no tmux server runs', () => {
    const { tmux } = privateTmux();
    expect(liveTargets(tmux)).toEqual({ pid: 0, targets: new Set() });
  });

  it('reports the pid of the tmux server behind the panes', () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    launchSession(
      tmux,
      { cwd: tmpdir(), cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
      env,
    );
    const serverPid = Number(tmux.run(['display-message', '-p', '#{pid}']).trim());
    expect(liveTargets(tmux)?.pid).toBe(serverPid);
  });

  it('ignores a pane whose program has exited and was kept by remain-on-exit', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d', '--', 'sleep', '30']);
    tmux.run(['set-option', '-g', 'remain-on-exit', 'on']);
    tmux.run(['new-session', '-d', '-s', 'tabline-1a1b2c3d', '--', 'true']);
    await waitFor(() => tmux.run(['list-panes', '-a', '-F', '#{pane_dead}']).includes('1'));
    const targets = liveTargets(tmux)?.targets;
    expect(targets?.has('tabline-0a1b2c3d')).toBe(true);
    expect(targets?.has('tabline-1a1b2c3d')).toBe(false);
  });

  it.each(['a#{session_name}b', 'p#(touch TABLINE_MARKER)', '#', '##x#'])(
    'starts the program in a folder named %s exactly',
    async (folderName) => {
      const marker = `tabline-marker-${String(process.pid)}-${Math.random().toString(16).slice(2, 8)}`;
      const parent = tempFolder('tabline-hash-');
      const cwd = join(parent, folderName.replace('TABLINE_MARKER', marker));
      mkdirSync(cwd);
      const markerPaths = [join(process.cwd(), marker), join(homedir(), marker), join(cwd, marker)];
      try {
        const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
        const name = launchSession(
          tmux,
          { cwd, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
          env,
        );
        const shownPath = () =>
          tmux.run(['display-message', '-p', '-t', `=${name}:`, '#{pane_current_path}']).trim();
        await waitFor(() => shownPath() === cwd).catch(() => undefined);
        expect(shownPath()).toBe(cwd);
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(markerPaths.filter((path) => existsSync(path))).toEqual([]);
      } finally {
        for (const path of markerPaths) rmSync(path, { force: true });
      }
    },
  );
});

function failingTmux(error: Error): Tmux {
  return {
    run: () => {
      throw error;
    },
    runAsync: () => Promise.reject(error),
    baseArgs: [],
    socketPath: '/tmp/tmux-1000/default',
  };
}

function withStderr(stderr: string, extra: object = {}): Error {
  return Object.assign(new Error('Command failed'), { stderr, ...extra });
}

describe('liveTargets failures', () => {
  it('sees no targets when the server is not running', () => {
    const tmux = failingTmux(withStderr('no server running on /tmp/tmux-1000/default\n'));
    expect(liveTargets(tmux)).toEqual({ pid: 0, targets: new Set() });
  });

  it('sees no targets when the socket file does not exist', () => {
    const tmux = failingTmux(
      withStderr('error connecting to /tmp/tmux-1000/x (No such file or directory)\n'),
    );
    expect(liveTargets(tmux)).toEqual({ pid: 0, targets: new Set() });
  });

  it('cannot tell when the socket is not permitted', () => {
    const tmux = failingTmux(
      withStderr('error connecting to /tmp/tmux-1000/x (Permission denied)\n'),
    );
    expect(liveTargets(tmux)).toBeNull();
  });

  it('cannot tell when tmux fails for an unknown reason', () => {
    expect(liveTargets(failingTmux(withStderr('something odd')))).toBeNull();
  });

  it('cannot tell when tmux times out', () => {
    const tmux = failingTmux(withStderr('', { code: 'ETIMEDOUT' }));
    expect(liveTargets(tmux)).toBeNull();
  });
});

describe('liveTargets without tmux', () => {
  it('reports that it cannot tell when tmux cannot be run', () => {
    const missing = {
      run: () => {
        throw Object.assign(new Error('spawn tmux ENOENT'), { code: 'ENOENT' });
      },
      runAsync: () =>
        Promise.reject(Object.assign(new Error('spawn tmux ENOENT'), { code: 'ENOENT' })),
      baseArgs: [],
      socketPath: '/tmp/tmux-1000/default',
    };
    expect(liveTargets(missing)).toBeNull();
  });
});

describe('tmuxArgument', () => {
  it('escapes a trailing semicolon so tmux does not split the command there', () => {
    expect(tmuxArgument('x;')).toBe('x\\;');
    expect(tmuxArgument('a;b')).toBe('a;b');
    expect(tmuxArgument('plain')).toBe('plain');
  });

  it('refuses an argument that ends in a backslash and a semicolon', () => {
    expect(() => tmuxArgument('x\\;')).toThrow(UnsafeTmuxArgument);
  });
});

describe('launch failures', () => {
  it.each([
    ['ProgramExitedAtOnce', ProgramExitedAtOnce],
    ['FolderMissing', FolderMissing],
    ['UnsafeTmuxArgument', UnsafeTmuxArgument],
  ])('names the %s class on its instances', (name, failure) => {
    expect(new failure('x').name).toBe(name);
    expect(new failure('x')).toBeInstanceOf(LaunchFailure);
  });
});

describe('liveTargetsAsync failures', () => {
  it('sees no targets when the server is not running', async () => {
    const tmux = failingTmux(withStderr('no server running on /tmp/tmux-1000/default\n'));
    expect(await liveTargetsAsync(tmux)).toEqual({ pid: 0, targets: new Set() });
  });

  it('cannot tell when tmux fails for an unknown reason', async () => {
    expect(await liveTargetsAsync(failingTmux(withStderr('something odd')))).toBeNull();
  });
});

function tmuxThatWaitsForTheProgramToExit(tmux: Tmux): Tmux {
  return {
    ...tmux,
    runAsync: async (args, input) => {
      const output = await tmux.runAsync(args, input);
      if (args[0] === 'new-session') {
        await waitFor(() => liveTargets(tmux)?.targets.size === 0);
      }
      return output;
    },
  };
}

describe.skipIf(!tmuxAvailable())('launchSessionAsync', () => {
  it('starts the program in a named session that liveTargetsAsync then sees', async () => {
    const claude = fakeClaude('sleep 30');
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    const folder = tempFolder('tabline-async-');
    const target = await launchSessionAsync(
      tmux,
      { cwd: folder, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
      env,
    );
    expect((await liveTargetsAsync(tmux))?.targets.has(target)).toBe(true);
  });

  it('sees the program on a machine without a UTF-8 locale', async () => {
    const { tmux, env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude('sleep 30'),
      LANG: undefined,
      LC_ALL: undefined,
      LC_CTYPE: undefined,
    });
    const target = await launchSessionAsync(
      tmux,
      {
        cwd: tempFolder('tabline-async-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: true,
      },
      env,
    );
    expect((await liveTargetsAsync(tmux))?.targets.has(target)).toBe(true);
    expect((await paneOfSessionAsync(tmux, target))?.pid).toBeGreaterThan(0);
  });

  it('explains a program that exits at once', async () => {
    const claude = fakeClaude('exit 3');
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: claude });
    const folder = tempFolder('tabline-async-');
    await expect(
      launchSessionAsync(
        tmuxThatWaitsForTheProgramToExit(tmux),
        { cwd: folder, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
        env,
      ),
    ).rejects.toThrow('exited as soon as it started');
  });

  it('tells what a program printed before it exited at once, without the secrets of its launch', async () => {
    const program = fakeClaude('echo "config missing for $API_SECRET, run setup"; exit 1');
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: program });
    const beforeCheck: Tmux = {
      ...tmux,
      runAsync: async (args, input) => {
        if (args[0] === 'display-message') {
          await waitFor(() => tmux.run(['list-panes', '-a', '-F', '#{pane_dead}']).trim() === '1');
        }
        return tmux.runAsync(args, input);
      },
    };
    const slow = fakeClaude(`sleep 0.3; exec "${program}"`);
    const failure = await launchSessionAsync(
      beforeCheck,
      {
        cwd: tempFolder('tabline-async-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: true,
        profile: {
          id: 1,
          createdAt: '2026-12-22T00:00:00.000Z',
          name: 'Wrapper',
          command: slow,
          args: [],
          environment: { API_SECRET: 'hunter2-long' },
        },
      },
      env,
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProgramExitedAtOnce);
    expect((failure as Error).message).toBe(
      `${slow} exited as soon as it started: config missing for ••••, run setup`,
    );
    expect(liveTargets(tmux)?.targets.size ?? 0).toBe(0);
  });

  it('explains a missing program even when the machine is slow to try it, and leaves no session', async () => {
    const slowFolder = tempFolder('tabline-slow-env-');
    writeFileSync(
      join(slowFolder, 'env'),
      `#!/bin/bash\nexec -a env bash -c 'sleep 0.4; exec /usr/bin/env "$@"' env "$@"\n`,
      { mode: 0o755 },
    );
    const { tmux, env } = privateTmux({
      TABLINE_CLAUDE: '/nonexistent/claude',
      PATH: `${slowFolder}:${process.env['PATH'] ?? ''}`,
    });
    await expect(
      launchSessionAsync(
        tmux,
        {
          cwd: tempFolder('tabline-async-'),
          cardId: null,
          resume: null,
          claudeArgs: [],
          keepExitedPane: true,
        },
        env,
      ),
    ).rejects.toThrow('/nonexistent/claude exited as soon as it started');
    expect(liveTargets(tmux)?.targets.size ?? 0).toBe(0);
  });
});

describe.skipIf(!tmuxAvailable())('closeLongDeadBoardSessions', () => {
  async function deadSession(tmux: Tmux, name: string): Promise<void> {
    await startDeadSession(tmux, name);
  }

  function sessionNames(tmux: Tmux): string[] {
    return tmux
      .run(['list-sessions', '-F', '#{session_name}'])
      .split('\n')
      .filter((name) => name !== '')
      .sort();
  }

  const later = () => Date.now() + 2000;

  it('closes a board session whose panes have all been dead longer than the grace period', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'keepalive', '--', 'sleep', '30']);
    await deadSession(tmux, 'tabline-0a1b2c3d');
    expect(await closeLongDeadBoardSessions(tmux, 1000, later(), new Map())).toBe(1);
    expect(sessionNames(tmux)).toEqual(['keepalive']);
  });

  it('keeps a dead board session within the grace period', async () => {
    const { tmux } = privateTmux();
    await deadSession(tmux, 'tabline-0a1b2c3d');
    expect(await closeLongDeadBoardSessions(tmux, 600_000, later(), new Map())).toBe(0);
    expect(sessionNames(tmux)).toEqual(['tabline-0a1b2c3d']);
  });

  it('keeps a dead board session while a client is attached to it', async () => {
    const { tmux, env } = privateTmux();
    await deadSession(tmux, 'tabline-0a1b2c3d');
    const client = spawn('tmux', attachArgs(tmux, 'tabline-0a1b2c3d'), {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      env: withoutOuterSession(env),
    });
    try {
      await waitFor(
        () =>
          tmux
            .run(['display-message', '-p', '-t', '=tabline-0a1b2c3d:', '#{session_attached}'])
            .trim() !== '0',
      );
      expect(await closeLongDeadBoardSessions(tmux, 1000, later(), new Map())).toBe(0);
      expect(sessionNames(tmux)).toEqual(['tabline-0a1b2c3d']);
    } finally {
      client.kill();
    }
  });

  it('keeps a board session whose program still runs', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d', '--', 'sleep', '30']);
    expect(await closeLongDeadBoardSessions(tmux, 0, later(), new Map())).toBe(0);
    expect(sessionNames(tmux)).toEqual(['tabline-0a1b2c3d']);
  });

  it('keeps a dead session the board did not name', async () => {
    const { tmux } = privateTmux();
    await deadSession(tmux, 'work');
    await deadSession(tmux, 'x tabline-0a1b2c3d');
    expect(await closeLongDeadBoardSessions(tmux, 1000, later(), new Map())).toBe(0);
    expect(sessionNames(tmux)).toEqual(['work', 'x tabline-0a1b2c3d']);
  });

  it('closes nothing when no tmux server runs', async () => {
    const { tmux } = privateTmux();
    expect(await closeLongDeadBoardSessions(tmux, 0, later(), new Map())).toBe(0);
  });

  it('closes a dead board session whose exit tmux has not recorded, by when the board first saw it dead', async () => {
    const { tmux } = privateTmux();
    tmux.run(['new-session', '-d', '-s', 'keepalive', '--', 'sleep', '30']);
    await startDeadSession(tmux, 'tabline-0a1b2c3d', { recordedExit: false });
    const firstSeenDead = new Map<string, number>();
    const seen = Date.now();
    const closed = [
      await closeLongDeadBoardSessions(tmux, 60_000, seen, firstSeenDead),
      await closeLongDeadBoardSessions(tmux, 60_000, seen + 120_000, firstSeenDead),
    ];
    expect(closed).toEqual([0, 1]);
    expect(sessionNames(tmux)).toEqual(['keepalive']);
  });
});

describe('closeLongDeadBoardSessions on a tmux that missed a pane exit', () => {
  function tmuxListing(lines: () => string): Tmux & { readonly killed: string[] } {
    const killed: string[] = [];
    return {
      killed,
      baseArgs: [],
      socketPath: '/tmp/tmux-1000/missed-exit',
      run: () => '',
      runAsync: (args) => {
        if (args[0] === 'kill-session') killed.push(String(args.at(-1)));
        return Promise.resolve(args[0] === 'list-panes' ? lines() : '');
      },
    };
  }

  const deadWithoutTime = '1\t0\t\t%3\ttabline-0a1b2c3d';

  it('counts a dead pane without a death time as dead since the board first saw it', async () => {
    const tmux = tmuxListing(() => deadWithoutTime);
    const firstSeenDead = new Map<string, number>();
    expect(await closeLongDeadBoardSessions(tmux, 1000, 50_000, firstSeenDead)).toBe(0);
    expect(await closeLongDeadBoardSessions(tmux, 1000, 50_999, firstSeenDead)).toBe(0);
    expect(tmux.killed).toEqual([]);
    expect(await closeLongDeadBoardSessions(tmux, 1000, 51_000, firstSeenDead)).toBe(1);
    expect(tmux.killed).toEqual(['=tabline-0a1b2c3d']);
  });

  it('starts the grace period again for a pane that came back to life in between', async () => {
    let listing = deadWithoutTime;
    const tmux = tmuxListing(() => listing);
    const firstSeenDead = new Map<string, number>();
    await closeLongDeadBoardSessions(tmux, 1000, 50_000, firstSeenDead);
    listing = '0\t0\t\t%3\ttabline-0a1b2c3d';
    await closeLongDeadBoardSessions(tmux, 1000, 50_500, firstSeenDead);
    listing = deadWithoutTime;
    expect(await closeLongDeadBoardSessions(tmux, 1000, 51_000, firstSeenDead)).toBe(0);
    expect(await closeLongDeadBoardSessions(tmux, 1000, 52_000, firstSeenDead)).toBe(1);
  });
});
