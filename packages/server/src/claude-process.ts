import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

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
}

export type StopOutcome = 'not-running' | 'stopped' | 'not-claude' | 'still-running';

export const claudeStopTimeoutMs = 5000;
const exitPollMs = 50;

export function procProcessTable(root = '/proc'): ProcessTable {
  return {
    userId: process.getuid?.() ?? -1,
    list: () => listProcIds(root),
    read: (pid) => readProcEntry(join(root, String(pid))),
    environmentOf: (pid) => readNullSeparated(join(root, String(pid), 'environ')),
    terminate: (pid) => {
      process.kill(pid, 'SIGTERM');
    },
    continueProcess: (pid) => {
      process.kill(pid, 'SIGCONT');
    },
  };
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

function claudeArgumentsOf(commandLine: readonly string[]): readonly string[] | null {
  const [program, script] = commandLine;
  if (program === undefined) return null;
  if (basename(program) === 'claude') return commandLine.slice(1);
  if (basename(program) === 'node' && script !== undefined && basename(script) === 'claude') {
    return commandLine.slice(2);
  }
  return null;
}

export function isClaudeCommandLine(commandLine: readonly string[]): boolean {
  const args = claudeArgumentsOf(commandLine);
  return args !== null && !args.includes('--chrome-native-host');
}

export function isClaudeOfUser(table: ProcessTable, entry: ProcessEntry | null): boolean {
  return entry !== null && entry.userId === table.userId && isClaudeCommandLine(entry.commandLine);
}

export function resumedSessionOf(commandLine: readonly string[]): string | null {
  if (!isClaudeCommandLine(commandLine)) return null;
  const args = claudeArgumentsOf(commandLine) ?? [];
  for (const [index, argument] of args.entries()) {
    if (argument.startsWith('--resume=')) return nonEmpty(argument.slice('--resume='.length));
    if (argument === '--resume' || argument === '-r') {
      const next = args[index + 1];
      return next === undefined || next.startsWith('-') ? null : next;
    }
  }
  return null;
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
