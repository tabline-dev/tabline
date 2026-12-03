import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export interface ProcessEntry {
  readonly userId: number;
  readonly commandLine: readonly string[];
}

export interface ProcessTable {
  readonly userId: number;
  readonly read: (pid: number) => ProcessEntry | null;
  readonly terminate: (pid: number) => void;
}

export type StopOutcome = 'not-running' | 'stopped' | 'not-claude' | 'still-running';

export const claudeStopTimeoutMs = 5000;
const exitPollMs = 50;

export function procProcessTable(root = '/proc'): ProcessTable {
  return {
    userId: process.getuid?.() ?? -1,
    read: (pid) => readProcEntry(join(root, String(pid))),
    terminate: (pid) => {
      process.kill(pid, 'SIGTERM');
    },
  };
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
  if (userId === undefined) return null;
  return {
    userId: Number(userId),
    commandLine: commandLine.split('\0').filter((argument) => argument !== ''),
  };
}

export function isClaudeCommandLine(commandLine: readonly string[]): boolean {
  const [program, script] = commandLine;
  if (program === undefined) return false;
  if (basename(program) === 'claude') return true;
  return basename(program) === 'node' && script !== undefined && basename(script) === 'claude';
}

export async function stopClaudeProcess(
  table: ProcessTable,
  pid: number,
  timeoutMs = claudeStopTimeoutMs,
): Promise<StopOutcome> {
  const entry = table.read(pid);
  if (entry === null) return 'not-running';
  if (entry.userId !== table.userId || !isClaudeCommandLine(entry.commandLine)) {
    return 'not-claude';
  }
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
