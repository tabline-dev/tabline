import type { DatabaseSync } from 'node:sqlite';
import { integer, oneOf, text } from './columns.ts';
import { inTransaction } from './database.ts';
import type { ClientBuckets } from './sign-in-codes.ts';

export const waitlistPlans = ['pro', 'team'] as const;
export const waitlistSources = ['board', 'site'] as const;
export const waitlistRequestsPerHour = 10;
export const waitlistRequestsPerWideBucketHour = 100;
export const defaultNewWaitlistEntriesPerHour = 200;

export type WaitlistPlan = (typeof waitlistPlans)[number];
export type WaitlistSource = (typeof waitlistSources)[number];

const hourMs = 60 * 60 * 1000;

export interface WaitlistEntry {
  readonly email: string;
  readonly plan: WaitlistPlan;
  readonly source: WaitlistSource;
  readonly createdAt: number;
}

export interface WaitlistSignUp extends ClientBuckets {
  readonly email: string;
  readonly plan: WaitlistPlan;
  readonly source: WaitlistSource;
  readonly now: Date;
  readonly newEntriesPerHour: number;
}

export type WaitlistOutcome = 'joined' | 'limited' | 'cloud_limited';

export function joinWaitlist(db: DatabaseSync, signUp: WaitlistSignUp): WaitlistOutcome {
  return inTransaction(db, () => {
    const at = signUp.now.getTime();
    const since = at - hourMs;
    db.prepare('DELETE FROM waitlist_request WHERE requested_at <= ?').run(since);
    if (requestsSince(db, 'ip', signUp.ip, since) >= waitlistRequestsPerHour) return 'limited';
    if (requestsSince(db, 'wide_ip', signUp.wideIp, since) >= waitlistRequestsPerWideBucketHour) {
      return 'limited';
    }
    db.prepare('INSERT INTO waitlist_request (ip, wide_ip, requested_at) VALUES (?, ?, ?)').run(
      signUp.ip,
      signUp.wideIp,
      at,
    );
    const isNew = !isOnWaitlist(db, signUp.email, signUp.plan);
    if (isNew && newEntriesSince(db, since) >= signUp.newEntriesPerHour) return 'cloud_limited';
    db.prepare(
      `INSERT INTO waitlist (email, plan, source, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (email, plan) DO NOTHING`,
    ).run(signUp.email, signUp.plan, signUp.source, at);
    return 'joined';
  });
}

function requestsSince(
  db: DatabaseSync,
  column: 'ip' | 'wide_ip',
  value: string,
  since: number,
): number {
  const row = db
    .prepare(
      `SELECT count(*) AS requested FROM waitlist_request WHERE ${column} = ? AND requested_at > ?`,
    )
    .get(value, since);
  return row === undefined ? 0 : integer(row, 'requested');
}

function isOnWaitlist(db: DatabaseSync, email: string, plan: WaitlistPlan): boolean {
  return (
    db.prepare('SELECT 1 FROM waitlist WHERE email = ? AND plan = ?').get(email, plan) !== undefined
  );
}

function newEntriesSince(db: DatabaseSync, since: number): number {
  const row = db
    .prepare('SELECT count(*) AS entries FROM waitlist WHERE created_at > ?')
    .get(since);
  return row === undefined ? 0 : integer(row, 'entries');
}

export function waitlistEntries(db: DatabaseSync, plan?: WaitlistPlan): WaitlistEntry[] {
  const rows =
    plan === undefined
      ? db.prepare('SELECT * FROM waitlist ORDER BY created_at, email, plan').all()
      : db
          .prepare('SELECT * FROM waitlist WHERE plan = ? ORDER BY created_at, email, plan')
          .all(plan);
  return rows.map((row) => ({
    email: text(row, 'email'),
    plan: oneOf(row, 'plan', waitlistPlans),
    source: oneOf(row, 'source', waitlistSources),
    createdAt: integer(row, 'created_at'),
  }));
}

export function waitlistCsvOf(entries: readonly WaitlistEntry[]): string {
  const lines = entries.map((entry) =>
    [entry.email, entry.plan, entry.source, new Date(entry.createdAt).toISOString()]
      .map(csvCellOf)
      .join(','),
  );
  return `${['email,plan,source,created_at', ...lines].join('\n')}\n`;
}

function csvCellOf(value: string): string {
  const inert = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(inert) ? `"${inert.replaceAll('"', '""')}"` : inert;
}
