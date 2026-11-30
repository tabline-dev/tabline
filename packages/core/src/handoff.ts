import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { inTransaction } from './transaction.ts';

export interface HandoffKey {
  readonly processId: number | null;
  readonly tmuxSocket: string | null;
  readonly tmuxServerPid: number | null;
  readonly tmuxTarget: string | null;
}

const forgottenAfterSeconds = 86_400;

export function recordHandoff(db: DatabaseSync, key: HandoffKey, cardId: number): void {
  if (key.processId === null && !hasWholeTmuxTriple(key)) return;
  inTransaction(db, () => {
    deleteHandoffsOlderThan(db, forgottenAfterSeconds);
    db.prepare(
      `INSERT INTO session_handoff (claude_pid, tmux_socket, tmux_server_pid, tmux_target, card_id)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(key.processId, key.tmuxSocket, key.tmuxServerPid, key.tmuxTarget, cardId);
  });
}

function deleteHandoffsOlderThan(db: DatabaseSync, seconds: number): void {
  db.prepare(
    `DELETE FROM session_handoff
     WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' seconds')`,
  ).run(seconds);
}

export function takeHandoff(
  db: DatabaseSync,
  key: HandoffKey,
  maxAgeSeconds: number,
): number | null {
  return inTransaction(db, () => {
    deleteHandoffsOlderThan(db, maxAgeSeconds);
    const rows = db.prepare('SELECT * FROM session_handoff ORDER BY id DESC').all();
    const match = rows.find((row) => sameProcess(key, toKey(row)));
    if (match === undefined) return null;
    db.prepare('DELETE FROM session_handoff WHERE id = ?').run(column.integer(match, 'id'));
    return column.integer(match, 'card_id');
  });
}

function toKey(row: column.Row): HandoffKey {
  return {
    processId: column.nullableInteger(row, 'claude_pid'),
    tmuxSocket: column.nullableText(row, 'tmux_socket'),
    tmuxServerPid: column.nullableInteger(row, 'tmux_server_pid'),
    tmuxTarget: column.nullableText(row, 'tmux_target'),
  };
}

function sameProcess(wanted: HandoffKey, recorded: HandoffKey): boolean {
  if (wanted.processId !== null && recorded.processId !== null) {
    return wanted.processId === recorded.processId;
  }
  return (
    hasWholeTmuxTriple(wanted) &&
    hasWholeTmuxTriple(recorded) &&
    wanted.tmuxSocket === recorded.tmuxSocket &&
    wanted.tmuxServerPid === recorded.tmuxServerPid &&
    wanted.tmuxTarget === recorded.tmuxTarget
  );
}

function hasWholeTmuxTriple(key: HandoffKey): boolean {
  return key.tmuxSocket !== null && key.tmuxServerPid !== null && key.tmuxTarget !== null;
}
