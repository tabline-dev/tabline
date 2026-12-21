import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isClaudeCommandLine,
  type ProcessEntry,
  type ProcessTable,
  processTableOfThisSystem,
  procProcessTable,
  psProcessTable,
  resumedSessionOf,
  stopClaudeProcess,
} from '../src/claude-process.ts';
import { runsProgram, tourProgramPath } from '../src/tour-program.ts';
import { tempFolder } from './temp-folder.ts';

const statusOf = (state: string, userId: number) =>
  `Name:\tclaude\nUmask:\t0002\nState:\t${state}\nTgid:\t4242\nPid:\t4242\nPPid:\t4100\nTracerPid:\t0\nUid:\t${String(userId)}\t${String(userId)}\t${String(userId)}\t${String(userId)}\nGid:\t1000\t1000\t1000\t1000\n`;

function fakeProc(
  entries: Record<string, { status: string; cmdline: string; environ?: string }>,
): string {
  const root = tempFolder('tabline-proc-');
  for (const [pid, entry] of Object.entries(entries)) {
    mkdirSync(join(root, pid));
    writeFileSync(join(root, pid, 'status'), entry.status);
    writeFileSync(join(root, pid, 'cmdline'), entry.cmdline);
    if (entry.environ !== undefined) writeFileSync(join(root, pid, 'environ'), entry.environ);
  }
  mkdirSync(join(root, 'self'));
  return root;
}

describe('procProcessTable', () => {
  it('reads the owner and the command line of a process from /proc', () => {
    const root = fakeProc({
      '4242': { status: statusOf('S (sleeping)', 1000), cmdline: 'claude\0--resume\0' },
    });
    expect(procProcessTable(root).read(4242)).toEqual({
      userId: 1000,
      parentId: 4100,
      commandLine: ['claude', '--resume'],
      stopped: false,
    });
  });

  it.each([['T (stopped)'], ['t (tracing stop)']])(
    'reads a process in state %s as stopped',
    (state) => {
      const root = fakeProc({ '4242': { status: statusOf(state, 1000), cmdline: 'claude\0' } });
      expect(procProcessTable(root).read(4242)?.stopped).toBe(true);
    },
  );

  it('lists the process ids in /proc', () => {
    const root = fakeProc({
      '4242': { status: statusOf('S (sleeping)', 1000), cmdline: 'claude\0' },
      '17': { status: statusOf('S (sleeping)', 1000), cmdline: 'bash\0' },
    });
    expect([...procProcessTable(root).list()].sort()).toEqual([17, 4242]);
  });

  it('reads the environment of a process, and none when it cannot', () => {
    const root = fakeProc({
      '4242': {
        status: statusOf('S (sleeping)', 1000),
        cmdline: 'claude\0',
        environ: 'HOME=/home/someone\0TABLINE_CARD_ID=7\0',
      },
    });
    const table = procProcessTable(root);
    expect(table.environmentOf(4242)).toEqual(['HOME=/home/someone', 'TABLINE_CARD_ID=7']);
    expect(table.environmentOf(4343)).toEqual([]);
  });

  it('finds no process that is missing or already a zombie', () => {
    const root = fakeProc({ '4242': { status: statusOf('Z (zombie)', 1000), cmdline: '' } });
    const table = procProcessTable(root);
    expect(table.read(4242)).toBeNull();
    expect(table.read(4343)).toBeNull();
  });
});

describe('isClaudeCommandLine', () => {
  it.each([
    [['claude']],
    [['claude', '--resume']],
    [['/home/someone/.local/bin/claude', '--chrome']],
    [['node', '/home/someone/.nvm/versions/node/v24/bin/claude', '--resume', 'x']],
    [['/usr/bin/node', '/usr/local/bin/claude']],
  ])('recognises %j as Claude Code', (commandLine) => {
    expect(isClaudeCommandLine(commandLine)).toBe(true);
  });

  it.each([
    [[]],
    [['bash']],
    [['sleep', 'claude']],
    [['node', 'server.js', 'claude']],
    [['/bin/sh', '/tmp/claude']],
    [['claude-helper']],
    [['/home/someone/.local/bin/claude', '--chrome-native-host']],
  ])('does not take %j for Claude Code', (commandLine) => {
    expect(isClaudeCommandLine(commandLine)).toBe(false);
  });
});

describe('the tour stand-in', () => {
  it('counts as the Claude Code of its session', () => {
    expect(isClaudeCommandLine([process.execPath, tourProgramPath, 'session-id'])).toBe(true);
    expect(resumedSessionOf([process.execPath, tourProgramPath, 'session-id'])).toBeNull();
  });

  it('is recognised when ps splits an install path with spaces into several arguments', () => {
    const program = '/opt/my apps/tracker/tour-session.ts';
    expect(
      runsProgram(['/usr/bin/node', '/opt/my', 'apps/tracker/tour-session.ts', 'id'], program),
    ).toBe(true);
    expect(runsProgram(['/usr/bin/node', '/elsewhere/tour-session.ts', 'id'], program)).toBe(false);
    expect(isClaudeCommandLine(['/usr/bin/node', '/elsewhere/tour-session.ts'])).toBe(false);
  });

  it('is only node running the stand-in, not another program opening its file', () => {
    const program = '/opt/tracker/tour-session.ts';
    expect(runsProgram(['vim', program], program)).toBe(false);
    expect(runsProgram(['/usr/bin/less', program, 'id'], program)).toBe(false);
    expect(runsProgram(['/home/a b/.nvm/bin/node', program, 'id'], program)).toBe(true);
    expect(runsProgram(['/home/a', 'b/.nvm/bin/node', program, 'id'], program)).toBe(true);
  });
});

describe('resumedSessionOf', () => {
  const id = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

  it.each([
    [['claude', '--resume', id]],
    [['claude', '-r', id, '--model', 'opus']],
    [['claude', `--resume=${id}`]],
    [['node', '/usr/local/bin/claude', '--resume', id]],
  ])('finds the session resumed by %j', (commandLine) => {
    expect(resumedSessionOf(commandLine)).toBe(id);
  });

  it.each([[['claude']], [['claude', '--resume']], [['claude', '--continue']]])(
    'finds no session in %j',
    (commandLine) => {
      expect(resumedSessionOf(commandLine)).toBeNull();
    },
  );
});

interface FakeTable extends ProcessTable {
  readonly terminated: number[];
}

function fakeTable(entry: ProcessEntry | null, exitsOnTerm: boolean, userId = 1000): FakeTable {
  const terminated: number[] = [];
  let running = entry;
  return {
    userId,
    terminated,
    list: () => [4242],
    environmentOf: () => [],
    read: () => running,
    terminate: (pid) => {
      terminated.push(pid);
      if (exitsOnTerm) running = null;
    },
    continueProcess: () => {
      throw new Error('A stop test tried to continue a process');
    },
  };
}

const claudeEntry: ProcessEntry = {
  userId: 1000,
  parentId: 1,
  commandLine: ['claude', '--resume'],
  stopped: false,
};

describe('stopClaudeProcess', () => {
  it('asks a Claude Code process of this user to stop and waits until it has', async () => {
    const table = fakeTable(claudeEntry, true);
    expect(await stopClaudeProcess(table, 4242, 200)).toBe('stopped');
    expect(table.terminated).toEqual([4242]);
  });

  it('answers that nothing ran when the process is already gone', async () => {
    const table = fakeTable(null, true);
    expect(await stopClaudeProcess(table, 4242, 200)).toBe('not-running');
    expect(table.terminated).toEqual([]);
  });

  it('leaves alone a process that is not Claude Code', async () => {
    const table = fakeTable(
      { userId: 1000, parentId: 1, commandLine: ['vim', 'notes'], stopped: false },
      true,
    );
    expect(await stopClaudeProcess(table, 4242, 200)).toBe('not-claude');
    expect(table.terminated).toEqual([]);
  });

  it('leaves alone a Claude Code process of another user', async () => {
    const table = fakeTable(
      { userId: 0, parentId: 1, commandLine: ['claude'], stopped: false },
      true,
    );
    expect(await stopClaudeProcess(table, 4242, 200)).toBe('not-claude');
    expect(table.terminated).toEqual([]);
  });

  it('gives up without a second signal when the process does not exit in time', async () => {
    const table = fakeTable(claudeEntry, false);
    const started = Date.now();
    expect(await stopClaudeProcess(table, 4242, 200)).toBe('still-running');
    expect(Date.now() - started).toBeGreaterThanOrEqual(190);
    expect(table.terminated).toEqual([4242]);
  });
});

const recordedMacPs = [
  '    1     0     0 Ss   /sbin/launchd',
  '  612     1   501 S    /Applications/Ghostty.app/Contents/MacOS/ghostty',
  ' 4242  4100   501 S+   node /Users/ana/.nvm/versions/node/v24.18.0/bin/claude --resume 0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d',
  ' 4243  4100   501 T+   claude',
  ' 4300     1   501 Z    (claude)',
  '',
].join('\n');

describe('psProcessTable', () => {
  function psTable(output: () => string) {
    let runs = 0;
    const table = psProcessTable(() => {
      runs += 1;
      return output();
    });
    return { table, runs: () => runs };
  }

  it('reads the owner, parent, state and command line of a process from ps', () => {
    const { table } = psTable(() => recordedMacPs);
    expect(table.read(4242)).toEqual({
      userId: 501,
      parentId: 4100,
      commandLine: [
        'node',
        '/Users/ana/.nvm/versions/node/v24.18.0/bin/claude',
        '--resume',
        '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d',
      ],
      stopped: false,
    });
    expect(table.read(4243)).toMatchObject({ commandLine: ['claude'], stopped: true });
  });

  it('lists the running processes and finds no zombie or missing one', () => {
    const { table } = psTable(() => recordedMacPs);
    expect(table.list()).toEqual([1, 612, 4242, 4243]);
    expect(table.read(4300)).toBeNull();
    expect(table.read(9999)).toBeNull();
  });

  it('runs ps once for a burst of reads', () => {
    const { table, runs } = psTable(() => recordedMacPs);
    table.list();
    table.read(4242);
    table.read(4243);
    expect(runs()).toBe(1);
  });

  it('reads ps again after it signals a process, so a continued process shows as running', () => {
    const { table, runs } = psTable(() => recordedMacPs);
    table.read(4243);
    table.continueProcess(process.pid);
    table.read(4243);
    expect(runs()).toBe(2);
  });

  it('knows no environment, so it finds no card launch by its variables', () => {
    const { table } = psTable(() => recordedMacPs);
    expect(table.environmentOf(4242)).toEqual([]);
    expect(table.checksUnavailable()).toBeNull();
  });

  it('says the process checks are unavailable when ps cannot run', () => {
    const { table } = psTable(() => {
      throw new Error('spawn ps ENOENT');
    });
    expect(table.read(4242)).toBeNull();
    expect(table.checksUnavailable()).toMatch(/ps/);
  });
});

describe('processTableOfThisSystem', () => {
  it('reads /proc where it exists', () => {
    const root = fakeProc({
      '4242': { status: statusOf('S (sleeping)', 1000), cmdline: 'claude\0' },
    });
    const table = processTableOfThisSystem({ procRoot: root, runPs: () => '' });
    expect(table.read(4242)?.commandLine).toEqual(['claude']);
  });

  it('falls back to ps where there is no /proc, as on macOS', () => {
    const table = processTableOfThisSystem({
      procRoot: join(tempFolder('tabline-noproc-'), 'proc'),
      runPs: () => recordedMacPs,
    });
    expect(table.read(4243)?.stopped).toBe(true);
  });
});
