import type { DatabaseSync } from 'node:sqlite';
import { integer, nullableInteger, type Row, text } from './columns.ts';
import { inTransaction } from './database.ts';
import type { AccountPlan, EntitlementPayload } from './entitlement.ts';

export class PaymentConflict extends Error {
  constructor(paymentId: string) {
    super(`Payment ${paymentId} was already applied to another account or period`);
    this.name = new.target.name;
  }
}

export interface Account {
  readonly id: number;
  readonly email: string;
  readonly createdAt: number;
  readonly trialUsed: boolean;
  readonly proUntil: number | null;
  readonly paid: boolean;
}

const dayMs = 24 * 60 * 60 * 1000;
const entitlementLifetimeMs = 7 * dayMs;
const longestEmail = 254;
const printableAscii = /^[\x21-\x7e]+$/;
const plainAddress = /^[^@<>"(),;:\\[\]]+@[^.@<>"(),;:\\[\]]+(\.[^.@<>"(),;:\\[\]]+)+$/;

export function normaliseEmail(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  const email = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
  if (email.length > longestEmail || !printableAscii.test(email)) return null;
  if (!plainAddress.test(email)) return null;
  return email;
}

const accountColumns = `
  id, email, created_at, trial_used, pro_until,
  EXISTS (SELECT 1 FROM pro_extension WHERE account_id = account.id) AS paid
`;

export function accountById(db: DatabaseSync, id: number): Account | null {
  const row = db.prepare(`SELECT ${accountColumns} FROM account WHERE id = ?`).get(id);
  return row === undefined ? null : accountOf(row);
}

function accountByEmail(db: DatabaseSync, email: string): Account | null {
  const row = db.prepare(`SELECT ${accountColumns} FROM account WHERE email = ?`).get(email);
  return row === undefined ? null : accountOf(row);
}

function accountOf(row: Row): Account {
  return {
    id: integer(row, 'id'),
    email: text(row, 'email'),
    createdAt: integer(row, 'created_at'),
    trialUsed: integer(row, 'trial_used') === 1,
    proUntil: nullableInteger(row, 'pro_until'),
    paid: integer(row, 'paid') === 1,
  };
}

export function signInAccount(
  db: DatabaseSync,
  email: string,
  trialDays: number,
  now: Date,
): Account {
  return inTransaction(db, () => {
    const existing = accountByEmail(db, email);
    const account = existing ?? createAccount(db, email, now);
    if (!account.trialUsed) startTrial(db, account, trialDays, now);
    return requireAccount(db, account.id);
  });
}

function createAccount(db: DatabaseSync, email: string, now: Date): Account {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO account (email, created_at) VALUES (?, ?)')
    .run(email, now.getTime());
  return requireAccount(db, Number(lastInsertRowid));
}

export function trialKeyOf(email: string): string {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const plus = local.indexOf('+');
  const base = plus > 0 ? local.slice(0, plus) : local;
  return `${base}${email.slice(at)}`;
}

function startTrial(db: DatabaseSync, account: Account, trialDays: number, now: Date): void {
  const { changes } = db
    .prepare(
      `INSERT INTO trial_key (key, account_id, used_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO NOTHING`,
    )
    .run(trialKeyOf(account.email), account.id, now.getTime());
  const proUntil =
    trialDays === 0 || changes === 0
      ? account.proUntil
      : Math.max(now.getTime(), account.proUntil ?? 0) + trialDays * dayMs;
  db.prepare('UPDATE account SET trial_used = 1, pro_until = ? WHERE id = ?').run(
    proUntil,
    account.id,
  );
}

function requireAccount(db: DatabaseSync, id: number): Account {
  const account = accountById(db, id);
  if (account === null) throw new Error(`Account ${String(id)} is missing`);
  return account;
}

export function extendPro(
  db: DatabaseSync,
  accountId: number,
  months: number,
  paymentId: string,
  now = new Date(),
): boolean {
  return inTransaction(db, () => {
    const applied = db
      .prepare(
        `INSERT INTO pro_extension (payment_id, account_id, months, applied_at)
         VALUES (?, ?, ?, ?) ON CONFLICT (payment_id) DO NOTHING`,
      )
      .run(paymentId, accountId, months, now.getTime());
    if (applied.changes === 0) {
      ensureSamePayment(db, accountId, months, paymentId);
      return false;
    }
    const account = requireAccount(db, accountId);
    const from = Math.max(now.getTime(), account.proUntil ?? 0);
    db.prepare('UPDATE account SET pro_until = ? WHERE id = ?').run(
      addMonths(from, months),
      accountId,
    );
    return true;
  });
}

function ensureSamePayment(
  db: DatabaseSync,
  accountId: number,
  months: number,
  paymentId: string,
): void {
  const row = db
    .prepare('SELECT account_id, months FROM pro_extension WHERE payment_id = ?')
    .get(paymentId);
  if (row === undefined) throw new Error(`Payment ${paymentId} is missing`);
  if (integer(row, 'account_id') !== accountId || integer(row, 'months') !== months) {
    throw new PaymentConflict(paymentId);
  }
}

export function addMonths(time: number, months: number): number {
  const date = new Date(time);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.getTime();
}

export function planOf(account: Account, now: Date): AccountPlan {
  if (account.proUntil === null || account.proUntil <= now.getTime()) return 'free';
  return account.paid ? 'pro' : 'trial';
}

export function entitlementPayloadOf(account: Account, now: Date): EntitlementPayload {
  const issuedAt = now.getTime();
  const expiresAt = Math.min(account.proUntil ?? issuedAt, issuedAt + entitlementLifetimeMs);
  return {
    accountId: account.id,
    plan: planOf(account, now),
    proUntil: account.proUntil === null ? null : new Date(account.proUntil).toISOString(),
    issuedAt: new Date(issuedAt).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
  };
}
