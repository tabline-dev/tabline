import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  beatBoardHeartbeat,
  boardHeartbeatPath,
  runningBoardPort,
} from '../src/board-heartbeat.ts';

function emptyHome(): string {
  return mkdtempSync(join(tmpdir(), 'tabline-heartbeat-'));
}

describe('the port of the running board', () => {
  it('is the port the beating board listens on', () => {
    const home = emptyHome();
    beatBoardHeartbeat(home, 5123);
    expect(runningBoardPort(home)).toBe(5123);
  });

  it('is unknown when no board beats', () => {
    expect(runningBoardPort(emptyHome())).toBeNull();
  });

  it('is unknown when the last beat is stale', () => {
    const home = emptyHome();
    beatBoardHeartbeat(home, 5123);
    const longAgo = new Date(Date.now() - 60_000);
    utimesSync(boardHeartbeatPath(home), longAgo, longAgo);
    expect(runningBoardPort(home)).toBeNull();
  });

  it('is unknown when a board from an older release wrote only its process id', () => {
    const home = emptyHome();
    writeFileSync(boardHeartbeatPath(home), '4242\n');
    expect(runningBoardPort(home)).toBeNull();
  });
});
