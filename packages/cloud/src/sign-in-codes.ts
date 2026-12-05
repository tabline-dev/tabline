import {
  createHmac,
  hkdfSync,
  type KeyObject,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { integer, nullableInteger, text } from './columns.ts';
import { inTransaction } from './database.ts';

export const codeLifetimeMs = 10 * 60 * 1000;
export const codesPerHour = 5;
export const triesPerCode = 5;
export const failedVerificationsPerHour = 20;
export const codesPerWideBucketHour = 50;
export const failedVerificationsPerWideBucketHour = 200;
export const defaultNewAddressCodesPerHour = 300;

const hourMs = 60 * 60 * 1000;
const codePattern = /^\d{6}$/;

export type CodeHasher = (email: string, code: string) => string;

export function codeHasherOf(signingKey: KeyObject): CodeHasher {
  const secret = Buffer.from(
    hkdfSync(
      'sha256',
      signingKey.export({ type: 'pkcs8', format: 'der' }),
      Buffer.alloc(0),
      'tracker-cloud sign-in code',
      32,
    ),
  );
  return (email, code) => createHmac('sha256', secret).update(`${email}\n${code}`).digest('hex');
}

export interface ClientBuckets {
  readonly ip: string;
  readonly wideIp: string;
}

export interface CodeRequest extends ClientBuckets {
  readonly email: string;
  readonly now: Date;
  readonly newAddressCodesPerHour: number;
}

export type IssuedCode =
  | { readonly kind: 'issued'; readonly code: string }
  | { readonly kind: 'limited' }
  | { readonly kind: 'cloud_limited' };

export function issueSignInCode(
  db: DatabaseSync,
  hashCode: CodeHasher,
  request: CodeRequest,
): IssuedCode {
  return inTransaction(db, () => {
    const since = request.now.getTime() - hourMs;
    if (codesSince(db, 'email', request.email, since) >= codesPerHour) return { kind: 'limited' };
    if (codesSince(db, 'ip', request.ip, since) >= codesPerHour) return { kind: 'limited' };
    if (codesSince(db, 'wide_ip', request.wideIp, since) >= codesPerWideBucketHour) {
      return { kind: 'limited' };
    }
    const withheld =
      !hasAccount(db, request.email) &&
      newAddressCodesSince(db, since) >= request.newAddressCodesPerHour;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const codeHash = hashCode(request.email, code);
    db.prepare(
      'INSERT INTO sign_in_code (email, code_hash, created_at, ip, wide_ip) VALUES (?, ?, ?, ?, ?)',
    ).run(
      request.email,
      withheld ? randomBytes(codeHash.length / 2).toString('hex') : codeHash,
      request.now.getTime(),
      request.ip,
      request.wideIp,
    );
    return withheld ? { kind: 'cloud_limited' } : { kind: 'issued', code };
  });
}

function codesSince(
  db: DatabaseSync,
  column: 'email' | 'ip' | 'wide_ip',
  value: string,
  since: number,
): number {
  const row = db
    .prepare(`SELECT count(*) AS issued FROM sign_in_code WHERE ${column} = ? AND created_at > ?`)
    .get(value, since);
  return row === undefined ? 0 : integer(row, 'issued');
}

function hasAccount(db: DatabaseSync, email: string): boolean {
  return db.prepare('SELECT 1 FROM account WHERE email = ?').get(email) !== undefined;
}

function newAddressCodesSince(db: DatabaseSync, since: number): number {
  const row = db
    .prepare(
      `SELECT count(*) AS issued FROM sign_in_code
       WHERE created_at > ? AND NOT EXISTS (SELECT 1 FROM account WHERE account.email = sign_in_code.email)`,
    )
    .get(since);
  return row === undefined ? 0 : integer(row, 'issued');
}

export interface CodeAttempt extends ClientBuckets {
  readonly email: string;
  readonly code: string;
  readonly now: Date;
}

export function redeemSignInCode(
  db: DatabaseSync,
  hashCode: CodeHasher,
  attempt: CodeAttempt,
): boolean {
  const { email, code, ip, wideIp, now } = attempt;
  const given = Buffer.from(hashCode(email, codePattern.test(code) ? code : ''), 'hex');
  return inTransaction(db, () => {
    const since = now.getTime() - hourMs;
    if (failuresSince(db, 'ip', ip, since) >= failedVerificationsPerHour) return false;
    if (failuresSince(db, 'wide_ip', wideIp, since) >= failedVerificationsPerWideBucketHour) {
      return false;
    }
    const redeemed = redeemNewestCode(db, email, given, now);
    if (!redeemed) {
      db.prepare('INSERT INTO failed_verification (ip, wide_ip, failed_at) VALUES (?, ?, ?)').run(
        ip,
        wideIp,
        now.getTime(),
      );
    }
    return redeemed;
  });
}

function failuresSince(
  db: DatabaseSync,
  column: 'ip' | 'wide_ip',
  value: string,
  since: number,
): number {
  const row = db
    .prepare(
      `SELECT count(*) AS failed FROM failed_verification WHERE ${column} = ? AND failed_at > ?`,
    )
    .get(value, since);
  return row === undefined ? 0 : integer(row, 'failed');
}

function redeemNewestCode(db: DatabaseSync, email: string, given: Buffer, now: Date): boolean {
  const row = db
    .prepare(
      `SELECT id, code_hash, attempts, used_at FROM sign_in_code
       WHERE email = ? AND created_at > ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(email, now.getTime() - codeLifetimeMs);
  if (row === undefined) return false;
  if (nullableInteger(row, 'used_at') !== null) return false;
  if (integer(row, 'attempts') >= triesPerCode) return false;
  const stored = Buffer.from(text(row, 'code_hash'), 'hex');
  const id = integer(row, 'id');
  if (stored.length === given.length && timingSafeEqual(stored, given)) {
    db.prepare('UPDATE sign_in_code SET used_at = ? WHERE id = ?').run(now.getTime(), id);
    return true;
  }
  db.prepare('UPDATE sign_in_code SET attempts = attempts + 1 WHERE id = ?').run(id);
  return false;
}
