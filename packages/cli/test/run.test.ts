import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createLaunchProfile,
  replaceClaudeArgs,
  sessionLaunchProfileId,
  setBoardProxy,
  setSessionLaunchProfile,
  setSessionProxyChoice,
} from '@tracker/core';
import { liveTargets, tmuxAvailable } from '@tracker/server';
import { describe, expect, it } from 'vitest';
import { tempFolder } from '../../server/test/temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from '../../server/test/tmux-harness.ts';
import { planAttach } from '../src/commands/run.ts';
import { firstLineOf } from '../src/errors.ts';
import { unexpectedFailure } from '../src/run.ts';
import { inDatabase, sendHook } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

const knownSessionId = '3f2b8c1e-5a47-4d9e-9b60-1c2d3e4f5a6b';

function startedName(stdout: string): string {
  const name = /Started (tabline-[0-9a-f]{8})/.exec(stdout)?.[1];
  expect(name).toBeDefined();
  return name ?? '';
}

describe('planAttach', () => {
  const named = { baseArgs: ['-L', 'work'], socketPath: '/tmp/tmux-1000/work' };
  const standard = { baseArgs: [], socketPath: '/tmp/tmux-1000/default' };

  it('attaches when the command runs outside tmux', () => {
    expect(planAttach(undefined, named, 'tabline-0a1b2c3d')).toEqual({ kind: 'attach' });
    expect(planAttach('', named, 'tabline-0a1b2c3d')).toEqual({ kind: 'attach' });
  });

  it('switches the current client when the command runs on the same tmux socket', () => {
    expect(planAttach('/tmp/tmux-1000/work,99,1', named, 'tabline-0a1b2c3d')).toEqual({
      kind: 'switch',
    });
  });

  it('prints how to attach when the command runs inside another tmux server', () => {
    expect(planAttach('/tmp/tmux-1000/default,99,1', named, 'tabline-0a1b2c3d')).toEqual({
      kind: 'print',
      message: 'Started tabline-0a1b2c3d. Attach with: tmux -L work attach -t tabline-0a1b2c3d',
    });
  });

  it('quotes socket paths and names that a shell would split', () => {
    const spaced = { baseArgs: ['-S', '/tmp/my dir/it`s'], socketPath: '/tmp/my dir/it`s' };
    expect(planAttach('/tmp/other,1,0', spaced, 'tabline-0a1b2c3d')).toEqual({
      kind: 'print',
      message:
        "Started tabline-0a1b2c3d. Attach with: tmux -S '/tmp/my dir/it`s' attach -t tabline-0a1b2c3d",
    });
  });

  it('prints the plain tmux command when the session is on the default socket', () => {
    expect(planAttach('/tmp/tmux-1000/work,99,1', standard, 'tabline-0a1b2c3d')).toEqual({
      kind: 'print',
      message: 'Started tabline-0a1b2c3d. Attach with: tmux attach -t tabline-0a1b2c3d',
    });
  });
});

describe.skipIf(!tmuxAvailable())('tabline run', () => {
  it('starts a detached session for a card in the card project folder', async () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login', '--item', 'Reproduce']);
    const out = join(sandbox.root, 'seen');
    const { env, tmux } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$PWD $TABLINE_CARD_ID" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--card', '1', '--detached'], {
      cwd: sandbox.root,
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    const name = startedName(result.stdout);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`${sandbox.project} 1`);
    expect(liveTargets(tmux)?.targets.has(name)).toBe(true);
  });

  it('passes claude arguments after --', async () => {
    const sandbox = createSandbox();
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$*" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--detached', '--', '--model', 'x'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe('--model x');
  });

  it('passes each claude argument after -- verbatim as its own argument', async () => {
    const sandbox = createSandbox();
    const out = join(sandbox.root, 'seen');
    const pwned = join(sandbox.root, 'pwned');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(
        `printf '%s\\n' "$@" > "${out}.part"; mv "${out}.part" "${out}"; sleep 30`,
      ),
    });
    const claudeArgs = [
      '--append-system-prompt',
      `it's "two words" $(touch ${pwned}); touch ${pwned} #{session_name};`,
      '',
    ];
    const result = sandbox.run(['run', '--detached', '--', ...claudeArgs], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').split('\n').slice(0, -1)).toEqual(claudeArgs);
    expect(existsSync(pwned)).toBe(false);
  });

  function wrapperRecording(sandbox: ReturnType<typeof createSandbox>) {
    const out = join(sandbox.root, 'seen');
    const claude = fakeClaude(
      `printf '%s|%s|%s\\n' "$*" "\${WRAPPED-unset}" "\${TABLINE_LAUNCH_PROFILE-unset}" > "${out}.part"; mv "${out}.part" "${out}"; sleep 30`,
    );
    const bin = join(sandbox.root, 'bin');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'claude-issue'),
      `#!/bin/sh\nexport WRAPPED=yes\nexec "${claude}" "$@"\n`,
      { mode: 0o755 },
    );
    const { env } = privateTmux();
    const runEnv = {
      TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
      PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    };
    const seen = async () => {
      await waitFor(() => existsSync(out));
      return readFileSync(out, 'utf8').trim();
    };
    return { runEnv, seen };
  }

  it('starts a new session through the launch profile it names', async () => {
    const sandbox = createSandbox();
    const profileId = inDatabase(
      sandbox,
      (db) =>
        createLaunchProfile(db, {
          name: 'Issue',
          command: 'claude-issue',
          environment: {},
          args: ['--channels', 'x'],
        }).id,
    );
    const { runEnv, seen } = wrapperRecording(sandbox);
    const result = sandbox.run(['run', '--profile', 'issue', '--detached', '--', '--verbose'], {
      env: runEnv,
    });
    expect(result.status).toBe(0);
    expect(await seen()).toBe(`--channels x --verbose|yes|${String(profileId)}`);
  });

  it('resumes a session through its own launch profile, or the one it names and keeps', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId);
    const [issue, nomina] = inDatabase(sandbox, (db) => {
      const fields = { command: 'claude-issue', environment: {}, args: [] };
      const ids = [
        createLaunchProfile(db, { ...fields, name: 'Issue' }).id,
        createLaunchProfile(db, { ...fields, name: 'Nomina', args: ['--nomina'] }).id,
      ];
      setSessionLaunchProfile(db, knownSessionId, ids[0] ?? null);
      return ids;
    });
    const { runEnv, seen } = wrapperRecording(sandbox);
    const result = sandbox.run(
      ['run', '--resume', knownSessionId, '--profile', 'Nomina', '--detached'],
      { env: runEnv },
    );
    expect(result.status).toBe(0);
    expect(await seen()).toBe(`--nomina --resume ${knownSessionId}|yes|${String(nomina)}`);
    expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, knownSessionId))).toBe(nomina);
    expect(issue).toBeGreaterThan(0);
  });

  it('keeps the launch profile of a session when the profile it names fails to start', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId);
    const issue = inDatabase(sandbox, (db) => {
      const fields = { environment: {}, args: [] };
      const id = createLaunchProfile(db, { ...fields, name: 'Issue', command: 'claude-issue' }).id;
      createLaunchProfile(db, { ...fields, name: 'Gone', command: 'claude-gone' });
      setSessionLaunchProfile(db, knownSessionId, id);
      return id;
    });
    const { runEnv } = wrapperRecording(sandbox);
    const result = sandbox.run(
      ['run', '--resume', knownSessionId, '--profile', 'Gone', '--detached'],
      { env: runEnv },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('claude-gone was not found on PATH');
    expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, knownSessionId))).toBe(issue);
  });

  it('refuses a launch profile it does not know', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['run', '--profile', 'Ghost', '--detached']);
    expect(result).toMatchObject({
      status: 1,
      stderr: 'tabline: No launch profile named Ghost\n',
    });
  });

  it('resumes a known session in its own project folder', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId);
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$PWD $*" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached'], {
      cwd: sandbox.root,
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`${sandbox.project} --resume ${knownSessionId}`);
  });

  it('resumes with the arguments saved on the board even after a hook carried the launch ones', async () => {
    const sandbox = createSandbox();
    const opus = { TABLINE_CLAUDE_ARGS: '["--model","opus"]' };
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId, { env: opus });
    inDatabase(sandbox, (db) => replaceClaudeArgs(db, knownSessionId, ['--model', 'sonnet']));
    sendHook(sandbox, 'stop', 'stop', knownSessionId, { env: opus });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$*" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`--resume ${knownSessionId} --model sonnet`);
  });

  it('resumes a known session through the proxy the board chose for it', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId);
    inDatabase(sandbox, (db) => {
      setBoardProxy(db, { url: 'http://proxy.lan:3128', noProxy: '' });
      setSessionProxyChoice(db, knownSessionId, {
        kind: 'custom',
        proxy: { url: 'http://other.lan:8080', noProxy: 'localhost' },
      });
    });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$HTTPS_PROXY $NO_PROXY" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe('http://other.lan:8080 localhost');
  });

  it('starts a new session through the board default proxy', async () => {
    const sandbox = createSandbox();
    inDatabase(sandbox, (db) => {
      setBoardProxy(db, { url: 'http://proxy.lan:3128', noProxy: '' });
    });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$HTTPS_PROXY" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe('http://proxy.lan:3128');
  });

  it('resumes a known session with the Claude arguments it was launched with', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId, {
      env: { TABLINE_CLAUDE_ARGS: '["--channels","plugin:telegram@claude-plugins-official"]' },
    });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$* | $TABLINE_CLAUDE_ARGS" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(
      `--resume ${knownSessionId} --channels plugin:telegram@claude-plugins-official | ["--channels","plugin:telegram@claude-plugins-official"]`,
    );
  });

  it('resumes with the arguments after -- in place of the stored ones, even none', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId, {
      env: { TABLINE_CLAUDE_ARGS: '["--channels","x"]' },
    });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$*" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached', '--'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`--resume ${knownSessionId}`);
  });

  it('keeps the pane of a detached session once Claude exits, so the board can offer Resume', () => {
    const sandbox = createSandbox();
    const { env, tmux } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const result = sandbox.run(['run', '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    const name = startedName(result.stdout);
    expect(tmux.run(['show-options', '-w', '-t', `=${name}:`, '-v', 'remain-on-exit']).trim()).toBe(
      'on',
    );
  });

  it('starts a resumed session in the folder it last ran in, not the project root', async () => {
    const sandbox = createSandbox();
    const subfolder = join(sandbox.project, 'packages', 'web');
    mkdirSync(subfolder, { recursive: true });
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId, {
      overrides: { cwd: subfolder },
    });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude(`echo "$PWD" > "${out}"; sleep 30`) });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached'], {
      cwd: sandbox.root,
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(subfolder);
  });

  it('starts a resumed session in its own folder even when a card is named too', async () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    const subfolder = join(sandbox.project, 'api');
    mkdirSync(subfolder, { recursive: true });
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId, {
      overrides: { cwd: subfolder },
    });
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TABLINE_CLAUDE: fakeClaude(`echo "$PWD $TABLINE_CARD_ID" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--card', '1', '--resume', knownSessionId, '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`${subfolder} 1`);
  });

  it('refuses a card that does not exist', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const result = sandbox.run(['run', '--card', '9', '--detached'], {
      env: { TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Card #9 does not exist');
  });

  it('refuses a resume value that is not a session id', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const result = sandbox.run(['run', '--resume=--dangerous', '--detached'], {
      env: { TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Expected a Claude session id, got --dangerous');
  });

  it('refuses to resume a session the tracker has never seen', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const unknown = '00000000-0000-4000-8000-000000000000';
    const result = sandbox.run(['run', '--resume', unknown, '--detached'], {
      env: { TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`tabline: Session ${unknown} is not known to Tabline\n`);
  });

  it('refuses claude arguments that end in a backslash and a semicolon', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const result = sandbox.run(['run', '--detached', '--', String.raw`a\;`], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toMatch(/^tabline: /);
  });

  it('reports a claude that exits at once as a one-line error', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exit 1') });
    const result = sandbox.run(['run', '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toMatch(/^tabline: .* exited as soon as it started\n$/);
  });

  it('reports a tmux failure that is not a known launch failure as an unexpected one-line error', () => {
    const sandbox = createSandbox();
    const blocker = join(sandbox.root, 'blocker');
    writeFileSync(blocker, 'a file where the tmux folder should be');
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const result = sandbox.run(['run', '--detached'], {
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
        TMUX_TMPDIR: blocker,
      },
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/^tabline: [^\n]+\n$/);
  });

  it('reports a project folder that no longer exists as a runtime error', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    rmSync(sandbox.project, { recursive: true });
    const { env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('sleep 30') });
    const result = sandbox.run(['run', '--card', '1', '--detached'], {
      cwd: sandbox.root,
      env: {
        TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'],
        TABLINE_CLAUDE: env['TABLINE_CLAUDE'],
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`tabline: Folder ${sandbox.project} does not exist\n`);
  });

  it('refuses words that are not after -- and says where claude arguments go', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const result = sandbox.run(['run', '--detached', 'fix', 'the', 'bug'], {
      env: { TABLINE_TMUX_SOCKET: env['TABLINE_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('after --');
    expect(result.stderr).toContain('Usage: tabline run');
  });
});

describe('tabline run without tmux', () => {
  it('explains that tmux is needed', () => {
    const sandbox = createSandbox();
    const emptyPath = tempFolder('tabline-no-tmux-');
    const result = sandbox.run(['run', '--detached'], { env: { PATH: emptyPath } });
    expect(spawnSync('tmux', ['-V'], { env: { PATH: emptyPath } }).error).toBeDefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('tabline run needs tmux');
  });
});

describe('error messages', () => {
  it('names an error with an empty message by its class in an unexpected failure', () => {
    expect(unexpectedFailure(new RangeError(''), false)).toBe('tabline: RangeError');
  });

  it('names an error with an empty message by its class in a launch failure line', () => {
    expect(firstLineOf(new RangeError(''))).toBe('RangeError');
  });

  it('keeps only the first line of a launch failure message', () => {
    expect(firstLineOf(new Error('first\nsecond'))).toBe('first');
  });
});

describe('tabline --version', () => {
  it('prints Tabline and the version of the package it was installed from', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { readonly version: string };
    const result = createSandbox().run(['--version']);
    expect(result).toEqual({ status: 0, stdout: `Tabline ${manifest.version}\n`, stderr: '' });
  });
});
