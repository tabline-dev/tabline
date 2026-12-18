import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const boardHeartbeatMs = 5000;
export const boardHeartbeatStaleMs = 15_000;

export function boardHeartbeatPath(home: string): string {
  return join(home, 'board-heartbeat');
}

export function beatBoardHeartbeat(home: string, port: number): void {
  writeFileSync(boardHeartbeatPath(home), `${String(process.pid)}\n${String(port)}\n`);
}

export function stopBoardHeartbeat(home: string): void {
  rmSync(boardHeartbeatPath(home), { force: true });
}

export function boardIsRunning(home: string, now: Date = new Date()): boolean {
  let beatAt: number;
  try {
    beatAt = statSync(boardHeartbeatPath(home)).mtimeMs;
  } catch {
    return false;
  }
  return now.getTime() - beatAt < boardHeartbeatStaleMs;
}

export function runningBoardPort(home: string, now: Date = new Date()): number | null {
  if (!boardIsRunning(home, now)) return null;
  let lines: string[];
  try {
    lines = readFileSync(boardHeartbeatPath(home), 'utf8').split('\n');
  } catch {
    return null;
  }
  const port = Number(lines[1]);
  return Number.isInteger(port) && port > 0 ? port : null;
}
