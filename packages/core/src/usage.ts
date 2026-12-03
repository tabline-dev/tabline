import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { UsageStillAtLimit } from './errors.ts';
import { clearPause, getSession } from './sessions.ts';
import { inTransaction } from './transaction.ts';
import type {
  PauseReason,
  Session,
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

function newerWindow(stored: UsageWindow | null, reported: UsageWindow | null): UsageWindow | null {
  if (reported === null) return stored;
  if (stored === null || reported.resetsAt > stored.resetsAt) return reported;
  if (reported.resetsAt < stored.resetsAt) return stored;
  return reported.usedPercent >= stored.usedPercent ? reported : stored;
}

function confirms(reported: UsageWindow | null, merged: UsageWindow | null): boolean {
  return reported === null || sameWindow(reported, merged);
}

export function recordUsage(db: DatabaseSync, usage: UsageWindows, now = new Date()): boolean {
  const previous = latestUsage(db);
  const merged: UsageWindows = {
    fiveHour: newerWindow(previous?.fiveHour ?? null, usage.fiveHour),
    sevenDay: newerWindow(previous?.sevenDay ?? null, usage.sevenDay),
  };
  const current =
    confirms(usage.fiveHour, merged.fiveHour) && confirms(usage.sevenDay, merged.sevenDay);
  if (previous !== null) {
    const changed =
      !sameWindow(previous.fiveHour, merged.fiveHour) ||
      !sameWindow(previous.sevenDay, merged.sevenDay);
    const due = now.getTime() - Date.parse(previous.observedAt) >= unchangedRefreshMs;
    if (!changed && !(current && due)) return false;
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
    merged.fiveHour?.usedPercent ?? null,
    merged.fiveHour?.resetsAt ?? null,
    merged.sevenDay?.usedPercent ?? null,
    merged.sevenDay?.resetsAt ?? null,
    current || previous === null ? now.toISOString() : previous.observedAt,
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
        : [{ window, ...measured }],
    )
    .sort((left, right) => right.usedPercent - left.usedPercent);
  const [highest] = reached;
  if (highest === undefined) return null;
  const pausedUntil = reached
    .map((measured) => measured.resetsAt)
    .reduce((latest, resetsAt) => (resetsAt > latest ? resetsAt : latest));
  return { ...highest, pauseAtPercent, pausedUntil };
}

export interface PauseCheck {
  readonly cardId: number | null;
  readonly pauseAtPercent: number | null;
  readonly state: SessionState;
  readonly pausedUntil: string | null;
  readonly pauseReason: PauseReason | null;
  readonly usageOverrideUntil: string | null;
  readonly usage: UsageSnapshot | null;
}

export function pauseCheckOf(db: DatabaseSync, sessionId: string): PauseCheck | null {
  const row = db
    .prepare(
      `SELECT session.card_id, session.state, session.paused_until, session.pause_reason,
         session.usage_override_until, card.pause_at_percent, usage_snapshot.*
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
    usageOverrideUntil: column.nullableText(row, 'usage_override_until'),
    usage: snapshotOf(row),
  };
}

export function usageLimitOf(check: PauseCheck | null, now: Date): UsageLimit | null {
  if (check === null) return null;
  const limit = usageLimitReached(check.usage, check.pauseAtPercent, now);
  if (limit === null) return null;
  const overridden =
    check.usageOverrideUntil !== null && limit.pausedUntil <= check.usageOverrideUntil;
  return overridden ? null : limit;
}

export interface LiftOptions {
  readonly force: boolean;
  readonly now?: Date;
}

export function liftPause(db: DatabaseSync, sessionId: string, options: LiftOptions): Session {
  return inTransaction(db, () => {
    const session = getSession(db, sessionId);
    if (session.state !== 'paused') return session;
    const limit =
      session.pauseReason === 'usage'
        ? usageLimitOf(pauseCheckOf(db, sessionId), options.now ?? new Date())
        : null;
    if (limit !== null) {
      if (!options.force) throw new UsageStillAtLimit(limit.usedPercent, limit.pauseAtPercent);
      db.prepare('UPDATE session SET usage_override_until = ? WHERE id = ?').run(
        limit.pausedUntil,
        sessionId,
      );
    }
    return clearPause(db, sessionId);
  });
}
