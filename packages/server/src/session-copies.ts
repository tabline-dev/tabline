import { isClaudeOfUser, type ProcessTable, resumedSessionOf } from './claude-process.ts';
import type { Pane } from './tmux.ts';

export interface ClaudeCopy {
  readonly pid: number;
  readonly pane: Pane | null;
}

const maxAncestors = 64;

export function paneHolding(table: ProcessTable, pid: number, panes: readonly Pane[]): Pane | null {
  const byPid = new Map(panes.map((pane) => [pane.pid, pane]));
  let current = pid;
  for (let step = 0; step < maxAncestors && current > 1; step += 1) {
    const pane = byPid.get(current);
    if (pane !== undefined) return pane;
    const entry = table.read(current);
    if (entry === null) return null;
    current = entry.parentId;
  }
  return null;
}

function claudeProcesses(
  table: ProcessTable,
  matches: (pid: number, commandLine: readonly string[]) => boolean,
): number[] {
  return table.list().filter((pid) => {
    const entry = table.read(pid);
    return entry !== null && isClaudeOfUser(table, entry) && matches(pid, entry.commandLine);
  });
}

export function findSessionCopies(
  table: ProcessTable,
  panes: readonly Pane[],
  sessionId: string,
  recordedPid: number | null,
): ClaudeCopy[] {
  const pids = new Set(
    claudeProcesses(table, (_, commandLine) => resumedSessionOf(commandLine) === sessionId),
  );
  if (recordedPid !== null && isClaudeOfUser(table, table.read(recordedPid))) {
    pids.add(recordedPid);
  }
  return [...pids].map((pid) => ({ pid, pane: paneHolding(table, pid, panes) }));
}

export function findCardLaunches(
  table: ProcessTable,
  panes: readonly Pane[],
  cardId: number,
): ClaudeCopy[] {
  const cardEntry = `TABLINE_CARD_ID=${String(cardId)}`;
  return claudeProcesses(table, (pid) => table.environmentOf(pid).includes(cardEntry))
    .map((pid) => ({ pid, pane: paneHolding(table, pid, panes) }))
    .filter((copy) => copy.pane !== null);
}

export function paneShowsTarget(pane: Pane, target: string, socketPath: string): boolean {
  return pane.socketPath === socketPath && (pane.paneId === target || pane.sessionName === target);
}
