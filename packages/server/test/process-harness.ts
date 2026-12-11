import { type ProcessEntry, type ProcessTable, procProcessTable } from '../src/claude-process.ts';

export interface TestProcesses extends ProcessTable {
  readonly terminated: number[];
  readonly continued: number[];
}

export interface TestProcessOptions {
  readonly stubs?: readonly string[];
  readonly unchanged?: readonly string[];
  readonly fixed?: ReadonlyMap<number, ProcessEntry>;
  readonly environments?: ReadonlyMap<number, readonly string[]>;
  readonly exitsOnTerm?: boolean;
  readonly splitsArguments?: boolean;
  readonly onTerminate?: (pid: number) => void;
}

export const testUserId = process.getuid?.() ?? 1000;

export function claudeEntry(...args: string[]): ProcessEntry {
  return { userId: testUserId, parentId: 1, commandLine: ['claude', ...args], stopped: false };
}

export function testProcesses(options: TestProcessOptions = {}): TestProcesses {
  const stubs = new Set(options.stubs ?? []);
  const unchanged = new Set(options.unchanged ?? []);
  const readsReal = stubs.size > 0 || unchanged.size > 0;
  const fixed = options.fixed ?? new Map<number, ProcessEntry>();
  const real = procProcessTable();
  const terminated: number[] = [];
  const continued: number[] = [];
  const gone = new Set<number>();
  const stubEntry = (pid: number): ProcessEntry | null => {
    if (!readsReal) return null;
    const entry = real.read(pid);
    const [, script, ...rest] = entry?.commandLine ?? [];
    if (entry === null || script === undefined) return null;
    if (unchanged.has(script)) return entry;
    if (!stubs.has(script)) return null;
    return { ...entry, commandLine: ['claude', ...rest] };
  };
  return {
    userId: testUserId,
    ...(options.splitsArguments === undefined ? {} : { splitsArguments: options.splitsArguments }),
    terminated,
    continued,
    list: () => [...(readsReal ? real.list() : []), ...fixed.keys()],
    read: (pid) => (gone.has(pid) ? null : (fixed.get(pid) ?? stubEntry(pid))),
    environmentOf: (pid) =>
      options.environments?.get(pid) ?? (stubEntry(pid) === null ? [] : real.environmentOf(pid)),
    terminate: (pid) => {
      terminated.push(pid);
      options.onTerminate?.(pid);
      if (options.exitsOnTerm ?? true) gone.add(pid);
    },
    continueProcess: (pid) => {
      continued.push(pid);
      if (stubEntry(pid) !== null) process.kill(pid, 'SIGCONT');
    },
  };
}

export function noProcesses(): ProcessTable {
  return {
    userId: testUserId,
    list: () => [],
    read: () => null,
    environmentOf: () => [],
    terminate: (pid) => {
      throw new Error(`A test tried to signal process ${String(pid)}`);
    },
    continueProcess: (pid) => {
      throw new Error(`A test tried to signal process ${String(pid)}`);
    },
  };
}
