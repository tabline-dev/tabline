import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isTourStandInCommandLine } from './tour-program.ts';

export interface ProcessEntry {
  readonly userId: number;
  readonly parentId: number;
  readonly commandLine: readonly string[];
  readonly stopped: boolean;
}

export interface ProcessTable {
  readonly userId: number;
  readonly list: () => readonly number[];
  readonly read: (pid: number) => ProcessEntry | null;
  readonly environmentOf: (pid: number) => readonly string[];
  readonly terminate: (pid: number) => void;
  readonly continueProcess: (pid: number) => void;
  readonly checksUnavailable?: () => string | null;
  readonly splitsArguments?: boolean;
}

export type StopOutcome = 'not-running' | 'stopped' | 'not-claude' | 'still-running';

export const claudeStopTimeoutMs = 5000;
const exitPollMs = 50;

const signals = {
  terminate: (pid: number) => {
    process.kill(pid, 'SIGTERM');
  },
  continueProcess: (pid: number) => {
    process.kill(pid, 'SIGCONT');
  },
};

export function procProcessTable(root = '/proc'): ProcessTable {
  return {
    userId: process.getuid?.() ?? -1,
    checksUnavailable: () =>
      existsSync(join(root, 'self')) ? null : `there is no ${root} to check processes in`,
    list: () => listProcIds(root),
    read: (pid) => readProcEntry(join(root, String(pid))),
    environmentOf: (pid) => readNullSeparated(join(root, String(pid), 'environ')),
    ...signals,
  };
}

const psSnapshotMs = 250;
const psListing = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/;

export function parsePsListing(output: string): Map<number, ProcessEntry> {
  const entries = new Map<number, ProcessEntry>();
  for (const line of output.split('\n')) {
    const match = psListing.exec(line);
    if (match === null) continue;
    const [, pid, parentId, userId, state = '', args = ''] = match;
    if (state.startsWith('Z')) continue;
    entries.set(Number(pid), {
      userId: Number(userId),
      parentId: Number(parentId),
      commandLine: args
        .trim()
        .split(/\s+/)
        .filter((part) => part !== ''),
      stopped: state.startsWith('T'),
    });
  }
  return entries;
}

export function runPs(): string {
  return execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,uid=,state=,args='], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 5000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

export function psProcessTable(run: () => string = runPs): ProcessTable & {
  readonly checksUnavailable: () => string | null;
} {
  let snapshot: { readonly at: number; readonly entries: Map<number, ProcessEntry> } | null = null;
  let failure: string | null = null;
  const current = () => {
    if (snapshot !== null && Date.now() - snapshot.at < psSnapshotMs) return snapshot.entries;
    try {
      snapshot = { at: Date.now(), entries: parsePsListing(run()) };
      failure = null;
    } catch (error) {
      snapshot = null;
      failure = `ps could not list processes: ${error instanceof Error ? error.message : String(error)}`;
      return new Map<number, ProcessEntry>();
    }
    return snapshot.entries;
  };
  return {
    userId: process.getuid?.() ?? -1,
    splitsArguments: true,
    checksUnavailable: () => {
      current();
      return failure;
    },
    list: () => [...current().keys()],
    read: (pid) => current().get(pid) ?? null,
    environmentOf: () => [],
    terminate: (pid) => {
      snapshot = null;
      signals.terminate(pid);
    },
    continueProcess: (pid) => {
      snapshot = null;
      signals.continueProcess(pid);
    },
  };
}

export interface ProcessSources {
  readonly procRoot: string;
  readonly runPs: () => string;
}

export function processTableOfThisSystem(
  sources: ProcessSources = { procRoot: '/proc', runPs },
): ProcessTable {
  return existsSync(join(sources.procRoot, 'self'))
    ? procProcessTable(sources.procRoot)
    : psProcessTable(sources.runPs);
}

function listProcIds(root: string): number[] {
  try {
    return readdirSync(root)
      .filter((name) => /^[1-9][0-9]*$/.test(name))
      .map(Number);
  } catch {
    return [];
  }
}

function readNullSeparated(path: string): string[] {
  try {
    return splitNullSeparated(readFileSync(path, 'utf8'));
  } catch {
    return [];
  }
}

function splitNullSeparated(text: string): string[] {
  return text.split('\0').filter((part) => part !== '');
}

function readProcEntry(folder: string): ProcessEntry | null {
  let status: string;
  let commandLine: string;
  try {
    status = readFileSync(join(folder, 'status'), 'utf8');
    commandLine = readFileSync(join(folder, 'cmdline'), 'utf8');
  } catch {
    return null;
  }
  if (/^State:\s*[ZX]/m.test(status)) return null;
  const userId = /^Uid:\s*(\d+)/m.exec(status)?.[1];
  const parentId = /^PPid:\s*(\d+)/m.exec(status)?.[1];
  if (userId === undefined || parentId === undefined) return null;
  return {
    userId: Number(userId),
    parentId: Number(parentId),
    commandLine: splitNullSeparated(commandLine),
    stopped: /^State:\s*[Tt]/m.test(status),
  };
}

export function claudeArgumentsOf(commandLine: readonly string[]): readonly string[] | null {
  const [program, script] = commandLine;
  if (program === undefined) return null;
  if (basename(program) === 'claude') return commandLine.slice(1);
  if (basename(program) === 'node' && script !== undefined && basename(script) === 'claude') {
    return commandLine.slice(2);
  }
  return null;
}

export function isClaudeCommandLine(commandLine: readonly string[]): boolean {
  if (isTourStandInCommandLine(commandLine)) return true;
  const args = claudeArgumentsOf(commandLine);
  return args !== null && !args.includes('--chrome-native-host');
}

export function isClaudeOfUser(table: ProcessTable, entry: ProcessEntry | null): boolean {
  return entry !== null && entry.userId === table.userId && isClaudeCommandLine(entry.commandLine);
}

export function resumedSessionOf(commandLine: readonly string[]): string | null {
  if (!isClaudeCommandLine(commandLine)) return null;
  const args = claudeArgumentsOf(commandLine) ?? [];
  let resumed: string | null = null;
  for (const [index, argument] of args.entries()) {
    if (argument.startsWith('--resume=')) resumed = nonEmpty(argument.slice('--resume='.length));
    if (argument === '--resume' || argument === '-r') {
      const next = args[index + 1];
      resumed = next === undefined || next.startsWith('-') ? null : next;
    }
  }
  return resumed;
}

function nonEmpty(value: string): string | null {
  return value === '' ? null : value;
}

export async function stopClaudeProcess(
  table: ProcessTable,
  pid: number,
  timeoutMs = claudeStopTimeoutMs,
): Promise<StopOutcome> {
  const entry = table.read(pid);
  if (entry === null) return 'not-running';
  if (!isClaudeOfUser(table, entry)) return 'not-claude';
  try {
    table.terminate(pid);
  } catch {
    return table.read(pid) === null ? 'stopped' : 'still-running';
  }
  const deadline = Date.now() + timeoutMs;
  while (table.read(pid) !== null) {
    if (Date.now() >= deadline) return 'still-running';
    await sleep(exitPollMs);
  }
  return 'stopped';
}
