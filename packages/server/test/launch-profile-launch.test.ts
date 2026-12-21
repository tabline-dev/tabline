import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LaunchProfile } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { procProcessTable, resumedSessionOf } from '../src/claude-process.ts';
import { launchCommandOf } from '../src/launch-command.ts';
import { findSessionCopies } from '../src/session-copies.ts';
import {
  type Launch,
  LaunchFailure,
  launchSession,
  paneOfSessionAsync,
  tmuxAvailable,
} from '../src/tmux.ts';
import { testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function script(folder: string, name: string, body: string, mode = 0o755): string {
  const path = join(folder, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, mode);
  return path;
}

function profileOf(command: string, fields: Partial<LaunchProfile> = {}): LaunchProfile {
  return {
    id: 3,
    name: 'Issue',
    command,
    environment: {},
    args: [],
    createdAt: '2026-12-11 10:00:00',
    ...fields,
  };
}

describe('launchCommandOf', () => {
  it('finds a command name on the PATH of the board', () => {
    const bin = tempFolder('tabline-bin-');
    const wrapper = script(bin, 'claude-issue', 'exit 0');
    expect(launchCommandOf('claude-issue', { PATH: `/nowhere:${bin}` })).toEqual({
      found: true,
      path: wrapper,
    });
  });

  it('takes an absolute path to an executable file as it is', () => {
    const wrapper = script(tempFolder('tabline-bin-'), 'claude-nomina', 'exit 0');
    expect(launchCommandOf(wrapper, { PATH: '' })).toEqual({ found: true, path: wrapper });
  });

  it.each([
    ['a name missing from PATH', 'claude-issue', 'claude-issue was not found on PATH'],
    [
      'a relative path',
      'bin/claude-issue',
      'bin/claude-issue must be a name on PATH or an absolute path',
    ],
    ['an empty command', '  ', 'Name the command to run'],
  ])('explains %s', (_case, command, problem) => {
    expect(launchCommandOf(command, { PATH: tempFolder('tabline-bin-') })).toEqual({
      found: false,
      problem,
    });
  });

  it('refuses a command ending in ; that tmux would read as the end of its command', () => {
    const bin = tempFolder('tabline-bin-');
    const wrapper = script(bin, 'claude-issue;', 'exit 0');
    expect(launchCommandOf(wrapper, {})).toEqual({
      found: false,
      problem: `${wrapper} cannot end in ;`,
    });
    expect(launchCommandOf('claude-issue;', { PATH: bin })).toEqual({
      found: false,
      problem: 'claude-issue; cannot end in ;',
    });
  });

  it('refuses a file that is not executable and a folder', () => {
    const bin = tempFolder('tabline-bin-');
    const plain = script(bin, 'claude-plain', 'exit 0', 0o644);
    expect(launchCommandOf(plain, {})).toEqual({
      found: false,
      problem: `${plain} is not an executable file`,
    });
    expect(launchCommandOf(bin, {})).toEqual({
      found: false,
      problem: `${bin} is not an executable file`,
    });
    expect(launchCommandOf('claude-plain', { PATH: bin })).toEqual({
      found: false,
      problem: 'claude-plain was not found on PATH',
    });
  });
});

describe('resumedSessionOf a wrapper that resumes a fixed session first', () => {
  it('takes the session the board resumes last', () => {
    expect(
      resumedSessionOf([
        'claude',
        '--resume',
        'fixed-id',
        '--channels',
        'x',
        '--resume',
        sessionId,
      ]),
    ).toBe(sessionId);
  });
});

describe.skipIf(!tmuxAvailable())('launching through a launch profile', () => {
  function wrapperRecording() {
    const folder = tempFolder('tabline-profile-');
    const seen = join(folder, 'seen');
    const claude = fakeClaude(
      `printf '%s\\n%s\\n%s\\n%s\\n%s\\n' "$*" "\${WRAPPED-unset}" "\${API_TOKEN-unset}" "\${HTTPS_PROXY-unset}" "\${TABLINE_LAUNCH_PROFILE-unset}" > "${seen}.part"; mv "${seen}.part" "${seen}"; sleep 30`,
    );
    const bin = tempFolder('tabline-bin-');
    script(bin, 'claude-issue', `export WRAPPED=yes\nexec "${claude}" --from-wrapper "$@"`);
    const { tmux, env } = privateTmux({
      PATH: `${bin}:${process.env['PATH'] ?? ''}`,
      HTTPS_PROXY: undefined,
      TABLINE_CLAUDE: undefined,
    });
    const launchSeen = async () => {
      await waitFor(() => existsSync(seen));
      const [args = '', wrapped = '', token = '', proxy = '', profileId = ''] = readFileSync(
        seen,
        'utf8',
      ).split('\n');
      return { args, wrapped, token, proxy, profileId };
    };
    return { tmux, env, claude, launchSeen };
  }

  function launchOf(profile: LaunchProfile, fields: Partial<Launch> = {}): Launch {
    return {
      cwd: tempFolder('tabline-run-'),
      cardId: null,
      resume: sessionId,
      claudeArgs: ['--model', 'opus'],
      keepExitedPane: false,
      profile,
      ...fields,
    };
  }

  it('runs the command of the profile with its environment and its arguments before the board ones', async () => {
    const { tmux, env, launchSeen } = wrapperRecording();
    const profile = profileOf('claude-issue', {
      environment: { API_TOKEN: 'tok-secret-1' },
      args: ['--channels', 'plugin:telegram@official'],
    });
    launchSession(tmux, launchOf(profile), env);
    expect(await launchSeen()).toEqual({
      args: `--from-wrapper --channels plugin:telegram@official --resume ${sessionId} --model opus`,
      wrapped: 'yes',
      token: 'tok-secret-1',
      proxy: 'unset',
      profileId: '3',
    });
  });

  it('lets the proxy of the launch win over a proxy the profile sets', async () => {
    const { tmux, env, launchSeen } = wrapperRecording();
    const profile = profileOf('claude-issue', {
      environment: { HTTPS_PROXY: 'http://profile.lan:1' },
    });
    launchSession(
      tmux,
      launchOf(profile, {
        proxy: { kind: 'through', proxy: { url: 'http://board.lan:3128', noProxy: '' } },
      }),
      env,
    );
    expect((await launchSeen()).proxy).toBe('http://board.lan:3128');
  });

  it('keeps the proxy of the profile when the launch only inherits one', async () => {
    const { tmux, env, launchSeen } = wrapperRecording();
    const profile = profileOf('claude-issue', {
      environment: { HTTPS_PROXY: 'http://profile.lan:1' },
    });
    launchSession(tmux, launchOf(profile, { proxy: { kind: 'inherit' } }), env);
    expect((await launchSeen()).proxy).toBe('http://profile.lan:1');
  });

  it('refuses to launch a command it cannot find', () => {
    const { tmux, env } = wrapperRecording();
    expect(() => launchSession(tmux, launchOf(profileOf('claude-gone')), env)).toThrow(
      new LaunchFailure('claude-gone was not found on PATH'),
    );
  });

  it('keeps the environment values of the profile out of the error when tmux refuses the launch', () => {
    const { tmux, env } = wrapperRecording();
    const launch = launchOf(
      profileOf('claude-issue', { environment: { API_TOKEN: 'tok-secret-1' } }),
      { name: 'tabline-0a0b0c0d', cwd: tmpdir() },
    );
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
    expect(shown).not.toContain('tok-secret-1');
  });

  it('recognises the Claude process the wrapper execs as the copy of the resumed session', async () => {
    const { tmux, env, claude, launchSeen } = wrapperRecording();
    const name = launchSession(tmux, launchOf(profileOf('claude-issue')), env);
    await launchSeen();
    const pane = await paneOfSessionAsync(tmux, name);
    expect(pane).not.toBeNull();
    const real = procProcessTable().read(pane?.pid ?? 0);
    expect(real?.commandLine.slice(1)).toEqual([
      claude,
      '--from-wrapper',
      '--resume',
      sessionId,
      '--model',
      'opus',
    ]);
    const copies = findSessionCopies(
      testProcesses({ stubs: [claude] }),
      pane === null ? [] : [pane],
      sessionId,
      null,
    );
    expect(copies).toEqual([{ pid: pane?.pid, pane }]);
  });
});
