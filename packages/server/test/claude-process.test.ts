import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isClaudeCommandLine,
  type ProcessEntry,
  type ProcessTable,
  procProcessTable,
  stopClaudeProcess,
} from '../src/claude-process.ts';
import { tempFolder } from './temp-folder.ts';

const statusOf = (state: string, userId: number) =>
  `Name:\tclaude\nUmask:\t0002\nState:\t${state}\nTgid:\t4242\nPid:\t4242\nPPid:\t4100\nTracerPid:\t0\nUid:\t${String(userId)}\t${String(userId)}\t${String(userId)}\t${String(userId)}\nGid:\t1000\t1000\t1000\t1000\n`;

function fakeProc(entries: Record<string, { status: string; cmdline: string }>): string {
  const root = tempFolder('trk-proc-');
  for (const [pid, entry] of Object.entries(entries)) {
    mkdirSync(join(root, pid));
    writeFileSync(join(root, pid, 'status'), entry.status);
    writeFileSync(join(root, pid, 'cmdline'), entry.cmdline);
  }
  return root;
}

describe('procProcessTable', () => {
  it('reads the owner and the command line of a process from /proc', () => {
    const root = fakeProc({
      '4242': { status: statusOf('S (sleeping)', 1000), cmdline: 'claude\0--resume\0' },
    });
    expect(procProcessTable(root).read(4242)).toEqual({
      userId: 1000,
      commandLine: ['claude', '--resume'],
    });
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
  ])('does not take %j for Claude Code', (commandLine) => {
    expect(isClaudeCommandLine(commandLine)).toBe(false);
  });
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
    read: () => running,
    terminate: (pid) => {
      terminated.push(pid);
      if (exitsOnTerm) running = null;
    },
  };
}

const claudeEntry: ProcessEntry = { userId: 1000, commandLine: ['claude', '--resume'] };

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
    const table = fakeTable({ userId: 1000, commandLine: ['vim', 'notes'] }, true);
    expect(await stopClaudeProcess(table, 4242, 200)).toBe('not-claude');
    expect(table.terminated).toEqual([]);
  });

  it('leaves alone a Claude Code process of another user', async () => {
    const table = fakeTable({ userId: 0, commandLine: ['claude'] }, true);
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
