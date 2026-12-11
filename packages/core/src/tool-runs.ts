import type { DatabaseSync } from 'node:sqlite';
import { integer } from './columns.ts';

const forgottenAfterMs = 24 * 60 * 60 * 1000;

export function recordToolRunStart(
  db: DatabaseSync,
  sessionId: string,
  toolUseId: string,
  startedAtMs: number,
): void {
  db.prepare('DELETE FROM tool_run WHERE started_at_ms < ?').run(startedAtMs - forgottenAfterMs);
  db.prepare(
    `INSERT INTO tool_run (session_id, tool_use_id, started_at_ms)
     SELECT id, ?, ? FROM session WHERE id = ?
     ON CONFLICT (session_id, tool_use_id) DO UPDATE SET started_at_ms = excluded.started_at_ms`,
  ).run(toolUseId, startedAtMs, sessionId);
}

export function takeToolRunStart(
  db: DatabaseSync,
  sessionId: string,
  toolUseId: string,
): number | null {
  const row = db
    .prepare(
      'DELETE FROM tool_run WHERE session_id = ? AND tool_use_id = ? RETURNING started_at_ms',
    )
    .get(sessionId, toolUseId);
  return row === undefined ? null : integer(row, 'started_at_ms');
}
