import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { liveTargets, tmuxAvailable } from '@tracker/server';
import { describe, expect, it } from 'vitest';
import { fakeClaude, privateTmux, waitFor } from '../../server/test/tmux-harness.ts';
import { planAttach } from '../src/commands/run.ts';
import { sendHook } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

const knownSessionId = '3f2b8c1e-5a47-4d9e-9b60-1c2d3e4f5a6b';

function startedName(stdout: string): string {
  const name = /Started (trk-[0-9a-f]{8})/.exec(stdout)?.[1];
  expect(name).toBeDefined();
  return name ?? '';
}

describe('planAttach', () => {
  const named = { baseArgs: ['-L', 'work'], socketPath: '/tmp/tmux-1000/work' };
  const standard = { baseArgs: [], socketPath: '/tmp/tmux-1000/default' };

  it('attaches when the command runs outside tmux', () => {
    expect(planAttach(undefined, named, 'trk-0a1b2c3d')).toEqual({ kind: 'attach' });
    expect(planAttach('', named, 'trk-0a1b2c3d')).toEqual({ kind: 'attach' });
  });

  it('switches the current client when the command runs on the same tmux socket', () => {
    expect(planAttach('/tmp/tmux-1000/work,99,1', named, 'trk-0a1b2c3d')).toEqual({
      kind: 'switch',
    });
  });

  it('prints how to attach when the command runs inside another tmux server', () => {
    expect(planAttach('/tmp/tmux-1000/default,99,1', named, 'trk-0a1b2c3d')).toEqual({
      kind: 'print',
      message: 'Started trk-0a1b2c3d. Attach with: tmux -L work attach -t trk-0a1b2c3d',
    });
  });

  it('prints the plain tmux command when the session is on the default socket', () => {
    expect(planAttach('/tmp/tmux-1000/work,99,1', standard, 'trk-0a1b2c3d')).toEqual({
      kind: 'print',
      message: 'Started trk-0a1b2c3d. Attach with: tmux attach -t trk-0a1b2c3d',
    });
  });
});

describe.skipIf(!tmuxAvailable())('trk run', () => {
  it('starts a detached session for a card in the card project folder', async () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login', '--item', 'Reproduce']);
    const out = join(sandbox.root, 'seen');
    const { env, tmux } = privateTmux({
      TRK_CLAUDE: fakeClaude(`echo "$PWD $TRK_CARD_ID" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--card', '1', '--detached'], {
      cwd: sandbox.root,
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'], TRK_CLAUDE: env['TRK_CLAUDE'] },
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
      TRK_CLAUDE: fakeClaude(`echo "$*" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--detached', '--', '--model', 'x'], {
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'], TRK_CLAUDE: env['TRK_CLAUDE'] },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe('--model x');
  });

  it('resumes a known session in its own project folder', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', knownSessionId);
    const out = join(sandbox.root, 'seen');
    const { env } = privateTmux({
      TRK_CLAUDE: fakeClaude(`echo "$PWD $*" > "${out}"; sleep 30`),
    });
    const result = sandbox.run(['run', '--resume', knownSessionId, '--detached'], {
      cwd: sandbox.root,
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'], TRK_CLAUDE: env['TRK_CLAUDE'] },
    });
    expect(result.status).toBe(0);
    await waitFor(() => existsSync(out));
    expect(readFileSync(out, 'utf8').trim()).toBe(`${sandbox.project} --resume ${knownSessionId}`);
  });

  it('refuses a card that does not exist', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const result = sandbox.run(['run', '--card', '9', '--detached'], {
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Card #9 does not exist');
  });

  it('refuses a resume value that is not a session id', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const result = sandbox.run(['run', '--resume=--dangerous', '--detached'], {
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Expected a Claude session id, got --dangerous');
  });

  it('refuses to resume a session the tracker has never seen', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux();
    const unknown = '00000000-0000-4000-8000-000000000000';
    const result = sandbox.run(['run', '--resume', unknown, '--detached'], {
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`Session ${unknown} is not known to the tracker\n`);
  });

  it('refuses claude arguments that end in a backslash and a semicolon', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux({ TRK_CLAUDE: fakeClaude('sleep 30') });
    const result = sandbox.run(['run', '--detached', '--', String.raw`a\;`], {
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'], TRK_CLAUDE: env['TRK_CLAUDE'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
  });

  it('reports a claude that exits at once as a one-line error', () => {
    const sandbox = createSandbox();
    const { env } = privateTmux({ TRK_CLAUDE: fakeClaude('exit 1') });
    const result = sandbox.run(['run', '--detached'], {
      env: { TRK_TMUX_SOCKET: env['TRK_TMUX_SOCKET'], TRK_CLAUDE: env['TRK_CLAUDE'] },
    });
    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toContain('exited as soon as it started');
  });
});

describe('trk run without tmux', () => {
  it('explains that tmux is needed', () => {
    const sandbox = createSandbox();
    const emptyPath = mkdtempSync(join(tmpdir(), 'trk-no-tmux-'));
    const result = sandbox.run(['run', '--detached'], { env: { PATH: emptyPath } });
    expect(spawnSync('tmux', ['-V'], { env: { PATH: emptyPath } }).error).toBeDefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('trk run needs tmux');
  });
});
