import { rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const boardHeartbeatMs = 5000;
export const boardHeartbeatStaleMs = 15_000;

export function boardHeartbeatPath(home: string): string {
  return join(home, 'board-heartbeat');
}

export function beatBoardHeartbeat(home: string): void {
  writeFileSync(boardHeartbeatPath(home), `${String(process.pid)}\n`);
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
