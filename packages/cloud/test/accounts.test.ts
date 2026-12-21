import { chmodSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  accountById,
  addMonths,
  entitlementPayloadOf,
  extendPro,
  normaliseEmail,
  PaymentConflict,
  planOf,
  signInAccount,
  trialKeyOf,
} from '../src/accounts.ts';
import { openCloudDatabase } from '../src/database.ts';

const day = 24 * 60 * 60 * 1000;
const start = new Date('2027-01-10T12:00:00.000Z');
const trialDays = 14;

function stateFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-cloud-accounts-')));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

function database(): DatabaseSync {
  const db = openCloudDatabase(stateFolder());
  onTestFinished(() => {
    db.close();
  });
  return db;
}

function later(days: number): Date {
  return new Date(start.getTime() + days * day);
}

describe('email addresses', () => {
  it('are trimmed and lower-cased', () => {
    expect(normaliseEmail('  Ann.Lee@Example.COM ')).toBe('ann.lee@example.com');
  });

  it('lose one trailing dot of the domain', () => {
    expect(normaliseEmail('ann@example.com.')).toBe('ann@example.com');
  });

  it('are refused with control characters, inner whitespace or letters outside ASCII', () => {
    for (const raw of [
      'a\u0000nn@example.com',
      'ann@exa\u007fmple.com',
      'ann@example.com\u0008',
      'ann\t@example.com',
      'ann@exam ple.com',
      'анна@example.com',
      'ann@example.com..',
    ]) {
      expect(normaliseEmail(raw)).toBeNull();
    }
  });

  it('are at most 254 characters long', () => {
    const domain = '@example.com';
    expect(normaliseEmail(`${'a'.repeat(254 - domain.length)}${domain}`)).not.toBeNull();
    expect(normaliseEmail(`${'a'.repeat(255 - domain.length)}${domain}`)).toBeNull();
  });

  it('are refused when they are not one plain address', () => {
    for (const raw of [
      '',
      'ann',
      'ann@',
      '@example.com',
      'a b@example.com',
      'a@b.c\r\nBcc: x@y.z',
    ]) {
      expect(normaliseEmail(raw)).toBeNull();
    }
    expect(normaliseEmail(`${'a'.repeat(250)}@example.com`)).toBeNull();
  });
});

describe('the cloud database', () => {
  it('lives in the state folder, readable only by the cloud user', () => {
    const folder = stateFolder();
    openCloudDatabase(folder).close();
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(statSync(join(folder, 'cloud.db')).isFile()).toBe(true);
  });

  it('keeps the database and its WAL files readable only by the cloud user, even if they were not', () => {
    const folder = stateFolder();
    const db = openCloudDatabase(folder);
    signInAccount(db, 'ann@example.com', trialDays, start);
    for (const name of ['cloud.db', 'cloud.db-wal', 'cloud.db-shm']) {
      expect(statSync(join(folder, name)).mode & 0o777, name).toBe(0o600);
    }
    for (const name of ['cloud.db', 'cloud.db-wal', 'cloud.db-shm']) {
      chmodSync(join(folder, name), 0o644);
    }
    const again = openCloudDatabase(folder);
    for (const name of ['cloud.db', 'cloud.db-wal', 'cloud.db-shm']) {
      expect(statSync(join(folder, name)).mode & 0o777, name).toBe(0o600);
    }
    again.close();
    db.close();
  });

  it('opens again with the accounts it already holds', () => {
    const folder = stateFolder();
    const first = openCloudDatabase(folder);
    signInAccount(first, 'ann@example.com', trialDays, start);
    first.close();
    const second = openCloudDatabase(folder);
    onTestFinished(() => {
      second.close();
    });
    expect(accountById(second, 1)?.email).toBe('ann@example.com');
  });
});

describe('trial keys', () => {
  it('are the address without a plus suffix in the local part', () => {
    expect(trialKeyOf('ann+tracker@example.com')).toBe('ann@example.com');
    expect(trialKeyOf('ann+a+b@example.com')).toBe('ann@example.com');
    expect(trialKeyOf('ann@example.com')).toBe('ann@example.com');
  });

  it('keep a local part that starts with a plus', () => {
    expect(trialKeyOf('+ann@example.com')).toBe('+ann@example.com');
  });
});

describe('signing in to an account', () => {
  it('creates the account on the first sign-in and starts a trial of Pro', () => {
    const db = database();
    const account = signInAccount(db, 'ann@example.com', trialDays, start);
    expect(account).toMatchObject({ email: 'ann@example.com', trialUsed: true, paid: false });
    expect(account.proUntil).toBe(later(trialDays).getTime());
    expect(planOf(account, start)).toBe('trial');
  });

  it('gives the trial only once per account', () => {
    const db = database();
    const first = signInAccount(db, 'ann@example.com', trialDays, start);
    const again = signInAccount(db, 'ann@example.com', trialDays, later(30));
    expect(again.id).toBe(first.id);
    expect(again.proUntil).toBe(first.proUntil);
    expect(planOf(again, later(30))).toBe('free');
  });

  it('gives no second trial to an alias of an address that had one', () => {
    const db = database();
    signInAccount(db, 'ann@example.com', trialDays, start);
    const alias = signInAccount(db, 'ann+second@example.com', trialDays, later(1));
    expect(alias.trialUsed).toBe(true);
    expect(alias.proUntil).toBeNull();
    expect(planOf(alias, later(1))).toBe('free');
  });

  it('gives no trial to the plain address after an alias had it', () => {
    const db = database();
    signInAccount(db, 'ann+first@example.com', trialDays, start);
    const plain = signInAccount(db, 'ann@example.com', trialDays, later(1));
    expect(planOf(plain, later(1))).toBe('free');
  });

  it('gives a trial to each different address', () => {
    const db = database();
    signInAccount(db, 'ann@example.com', trialDays, start);
    const bob = signInAccount(db, 'bob@example.com', trialDays, start);
    expect(planOf(bob, start)).toBe('trial');
  });

  it('starts no trial when the trial is zero days long', () => {
    const db = database();
    const account = signInAccount(db, 'ann@example.com', 0, start);
    expect(account.proUntil).toBeNull();
    expect(planOf(account, start)).toBe('free');
  });
});

describe('extending Pro by a payment', () => {
  it('adds the months to the end of a running trial and makes the plan Pro', () => {
    const db = database();
    const { id } = signInAccount(db, 'ann@example.com', trialDays, start);
    expect(extendPro(db, id, 1, 'payment-1', later(1))).toBe(true);
    const account = accountById(db, id);
    expect(account?.proUntil).toBe(addMonths(later(trialDays).getTime(), 1));
    expect(account?.paid).toBe(true);
    expect(account === null ? null : planOf(account, later(1))).toBe('pro');
  });

  it('counts the months from now when Pro has already ended', () => {
    const db = database();
    const { id } = signInAccount(db, 'ann@example.com', trialDays, start);
    extendPro(db, id, 3, 'payment-1', later(100));
    expect(accountById(db, id)?.proUntil).toBe(addMonths(later(100).getTime(), 3));
  });

  it('stacks one payment on another', () => {
    const db = database();
    const { id } = signInAccount(db, 'ann@example.com', 0, start);
    extendPro(db, id, 1, 'payment-1', start);
    extendPro(db, id, 12, 'payment-2', later(2));
    expect(accountById(db, id)?.proUntil).toBe(addMonths(addMonths(start.getTime(), 1), 12));
  });

  it('applies each payment once however often it is reported', () => {
    const db = database();
    const { id } = signInAccount(db, 'ann@example.com', 0, start);
    expect(extendPro(db, id, 1, 'payment-1', start)).toBe(true);
    expect(extendPro(db, id, 1, 'payment-1', later(1))).toBe(false);
    expect(accountById(db, id)?.proUntil).toBe(addMonths(start.getTime(), 1));
  });

  it('refuses a payment id already applied to another account or period', () => {
    const db = database();
    const ann = signInAccount(db, 'ann@example.com', 0, start);
    const bob = signInAccount(db, 'bob@example.com', 0, start);
    extendPro(db, ann.id, 1, 'payment-1', start);
    expect(() => extendPro(db, bob.id, 1, 'payment-1', start)).toThrow(PaymentConflict);
    expect(() => extendPro(db, ann.id, 3, 'payment-1', start)).toThrow(PaymentConflict);
    expect(accountById(db, ann.id)?.proUntil).toBe(addMonths(start.getTime(), 1));
    expect(accountById(db, bob.id)?.proUntil).toBeNull();
  });

  it('lets the plan fall back to free after paid Pro ends', () => {
    const db = database();
    const { id } = signInAccount(db, 'ann@example.com', 0, start);
    extendPro(db, id, 1, 'payment-1', start);
    const account = accountById(db, id);
    expect(account === null ? null : planOf(account, later(40))).toBe('free');
  });
});

describe('calendar months', () => {
  it('keep the day of the month and the time of day', () => {
    expect(new Date(addMonths(Date.parse('2027-01-10T12:00:00.000Z'), 3)).toISOString()).toBe(
      '2027-04-10T12:00:00.000Z',
    );
  });

  it('end on the last day of a shorter month', () => {
    expect(new Date(addMonths(Date.parse('2027-01-31T08:00:00.000Z'), 1)).toISOString()).toBe(
      '2027-02-28T08:00:00.000Z',
    );
    expect(new Date(addMonths(Date.parse('2027-12-31T08:00:00.000Z'), 2)).toISOString()).toBe(
      '2028-02-29T08:00:00.000Z',
    );
  });
});

describe('the entitlement payload', () => {
  it('expires with Pro when Pro ends within a week', () => {
    const db = database();
    const account = signInAccount(db, 'ann@example.com', trialDays, start);
    expect(entitlementPayloadOf(account, later(10))).toEqual({
      accountId: account.id,
      plan: 'trial',
      proUntil: later(trialDays).toISOString(),
      issuedAt: later(10).toISOString(),
      expiresAt: later(trialDays).toISOString(),
    });
  });

  it('expires a week after it is issued when Pro lasts longer', () => {
    const db = database();
    const { id } = signInAccount(db, 'ann@example.com', 0, start);
    extendPro(db, id, 12, 'payment-1', start);
    const account = accountById(db, id);
    if (account === null) throw new Error('The account is missing');
    expect(entitlementPayloadOf(account, start)).toMatchObject({
      plan: 'pro',
      expiresAt: later(7).toISOString(),
    });
  });

  it('is already expired for a free account', () => {
    const db = database();
    const account = signInAccount(db, 'ann@example.com', 0, start);
    expect(entitlementPayloadOf(account, start)).toEqual({
      accountId: account.id,
      plan: 'free',
      proUntil: null,
      issuedAt: start.toISOString(),
      expiresAt: start.toISOString(),
    });
  });
});
