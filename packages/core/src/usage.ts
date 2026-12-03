import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import type {
  PauseReason,
  SessionState,
  UsageLimit,
  UsageSnapshot,
  UsageWindow,
  UsageWindowName,
  UsageWindows,
} from './types.ts';
import { pauseReasons, sessionStates } from './types.ts';

const unchangedRefreshMs = 60_000;

function windowOf(row: column.Row, prefix: string): UsageWindow | null {
  const usedPercent = column.nullableNumber(row, `${prefix}_percent`);
  const resetsAt = column.nullableText(row, `${prefix}_resets_at`);
  return usedPercent === null || resetsAt === null ? null : { usedPercent, resetsAt };
}

function snapshotOf(row: column.Row): UsageSnapshot | null {
  const observedAt = column.nullableText(row, 'observed_at');
  if (observedAt === null) return null;
  return {
    fiveHour: windowOf(row, 'five_hour'),
    sevenDay: windowOf(row, 'seven_day'),
    observedAt,
  };
}

export function latestUsage(db: DatabaseSync): UsageSnapshot | null {
  const row = db.prepare('SELECT * FROM usage_snapshot WHERE id = 1').get();
  return row === undefined ? null : snapshotOf(row);
}

function sameWindow(left: UsageWindow | null, right: UsageWindow | null): boolean {
  return left?.usedPercent === right?.usedPercent && left?.resetsAt === right?.resetsAt;
}

function sameWindows(left: UsageWindows, right: UsageWindows): boolean {
  return sameWindow(left.fiveHour, right.fiveHour) && sameWindow(left.sevenDay, right.sevenDay);
}

export function recordUsage(db: DatabaseSync, usage: UsageWindows, now = new Date()): boolean {
  const previous = latestUsage(db);
  if (
    previous !== null &&
    sameWindows(previous, usage) &&
    now.getTime() - Date.parse(previous.observedAt) < unchangedRefreshMs
  ) {
    return false;
  }
  db.prepare(
    `INSERT INTO usage_snapshot
       (id, five_hour_percent, five_hour_resets_at, seven_day_percent, seven_day_resets_at, observed_at)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       five_hour_percent = excluded.five_hour_percent,
       five_hour_resets_at = excluded.five_hour_resets_at,
       seven_day_percent = excluded.seven_day_percent,
       seven_day_resets_at = excluded.seven_day_resets_at,
       observed_at = excluded.observed_at`,
  ).run(
    usage.fiveHour?.usedPercent ?? null,
    usage.fiveHour?.resetsAt ?? null,
    usage.sevenDay?.usedPercent ?? null,
    usage.sevenDay?.resetsAt ?? null,
    now.toISOString(),
  );
  return true;
}

export function usageLimitReached(
  usage: UsageWindows | null,
  pauseAtPercent: number | null,
  now: Date,
): UsageLimit | null {
  if (usage === null || pauseAtPercent === null) return null;
  const windows: readonly (readonly [UsageWindowName, UsageWindow | null])[] = [
    ['five-hour', usage.fiveHour],
    ['seven-day', usage.sevenDay],
  ];
  const reached = windows
    .flatMap(([window, measured]) =>
      measured === null ||
      measured.usedPercent < pauseAtPercent ||
      Date.parse(measured.resetsAt) <= now.getTime()
        ? []
        : [{ window, ...measured, pauseAtPercent }],
    )
    .sort((left, right) => right.usedPercent - left.usedPercent);
  return reached[0] ?? null;
}

export interface PauseCheck {
  readonly cardId: number | null;
  readonly pauseAtPercent: number | null;
  readonly state: SessionState;
  readonly pausedUntil: string | null;
  readonly pauseReason: PauseReason | null;
  readonly usage: UsageSnapshot | null;
}

export function pauseCheckOf(db: DatabaseSync, sessionId: string): PauseCheck | null {
  const row = db
    .prepare(
      `SELECT session.card_id, session.state, session.paused_until, session.pause_reason,
         card.pause_at_percent, usage_snapshot.*
       FROM session
       LEFT JOIN card ON card.id = session.card_id
       LEFT JOIN usage_snapshot ON usage_snapshot.id = 1
       WHERE session.id = ?`,
    )
    .get(sessionId);
  if (row === undefined) return null;
  return {
    cardId: column.nullableInteger(row, 'card_id'),
    pauseAtPercent: column.nullableInteger(row, 'pause_at_percent'),
    state: column.oneOf(row, 'state', sessionStates),
    pausedUntil: column.nullableText(row, 'paused_until'),
    pauseReason: column.nullableOneOf(row, 'pause_reason', pauseReasons),
    usage: snapshotOf(row),
  };
}
