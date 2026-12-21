import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { chmodSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJson, type EntitlementPayload } from '@tracker/cloud/entitlement';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  accountFilePath,
  cloudPublicKeyOf,
  defaultCloudUrl,
  isPro,
  isSafeCloudUrl,
  readAccountFile,
  type StoredAccount,
  signedOutAccount,
  writeAccountFile,
} from '../src/account-file.ts';
import { AccountFileInvalid } from '../src/errors.ts';

function tempHome(): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-account-')));
  onTestFinished(() => {
    rmSync(home, { recursive: true, force: true });
  });
  return home;
}

const now = new Date('2027-01-10T12:00:00.000Z');

function cloudKeys(): { privateKey: KeyObject; publicKey: string } {
  const pair = generateKeyPairSync('ed25519');
  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

function entitlementOf(privateKey: KeyObject, changes: Partial<EntitlementPayload> = {}) {
  const payload = canonicalJson({
    accountId: 1,
    plan: 'pro',
    proUntil: '2027-03-05T00:00:00.000Z',
    issuedAt: '2027-01-10T00:00:00.000Z',
    expiresAt: '2027-01-17T00:00:00.000Z',
    ...changes,
  });
  return {
    payload,
    signature: sign(null, Buffer.from(payload), privateKey).toString('base64url'),
  };
}

function signedInAccount(publicKey: string, entitlement: StoredAccount['entitlement']) {
  return {
    ...signedOutAccount,
    cloudUrl: 'https://cloud.example',
    publicKey,
    token: 't'.repeat(43),
    entitlement,
  };
}

describe('the account file', () => {
  it('is missing until the board signs in', () => {
    expect(readAccountFile(tempHome())).toBeNull();
  });

  it('keeps the account in account.json readable only by the user', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    const account = signedInAccount(publicKey, entitlementOf(privateKey));
    writeAccountFile(home, account);
    expect(statSync(accountFilePath(home)).mode & 0o777).toBe(0o600);
    expect(readAccountFile(home)).toEqual(account);
  });

  it('makes the file private again when it is read', () => {
    const home = tempHome();
    writeAccountFile(home, signedOutAccount);
    chmodSync(accountFilePath(home), 0o644);
    readAccountFile(home);
    expect(statSync(accountFilePath(home)).mode & 0o777).toBe(0o600);
  });

  it('refuses a file that is not an account', () => {
    const home = tempHome();
    for (const text of ['not json', '[]', '{"token": 5}']) {
      writeFileSync(accountFilePath(home), text);
      expect(() => readAccountFile(home)).toThrow(AccountFileInvalid);
    }
  });
});

describe('isPro', () => {
  it('is true while a valid entitlement signed by the stored key has not expired', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(home, signedInAccount(publicKey, entitlementOf(privateKey)));
    expect(isPro(now, home, {})).toBe(true);
  });

  it('is true for a trial', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(
      home,
      signedInAccount(publicKey, entitlementOf(privateKey, { plan: 'trial' })),
    );
    expect(isPro(now, home, {})).toBe(true);
  });

  it('is false once the entitlement has expired', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(home, signedInAccount(publicKey, entitlementOf(privateKey)));
    expect(isPro(new Date('2027-01-17T00:00:00.000Z'), home, {})).toBe(false);
  });

  it('is false for a tampered entitlement or one signed by another key', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    const entitlement = entitlementOf(privateKey);
    writeAccountFile(
      home,
      signedInAccount(publicKey, {
        ...entitlement,
        payload: entitlement.payload.replace('2027-01-17', '2099-01-17'),
      }),
    );
    expect(isPro(now, home, {})).toBe(false);
    writeAccountFile(home, signedInAccount(cloudKeys().publicKey, entitlement));
    expect(isPro(now, home, {})).toBe(false);
  });

  it('checks against the key in TABLINE_CLOUD_PUBLIC_KEY when it is set', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(home, signedInAccount(publicKey, entitlementOf(privateKey)));
    expect(isPro(now, home, { TABLINE_CLOUD_PUBLIC_KEY: cloudKeys().publicKey })).toBe(false);
    expect(isPro(now, home, { TABLINE_CLOUD_PUBLIC_KEY: publicKey })).toBe(true);
  });

  it('is false for a free plan, without an account or with a broken file', () => {
    const home = tempHome();
    expect(isPro(now, home, {})).toBe(false);
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(home, signedInAccount(publicKey, entitlementOf(privateKey, { plan: 'free' })));
    expect(isPro(now, home, {})).toBe(false);
    writeFileSync(accountFilePath(home), 'not json');
    expect(isPro(now, home, {})).toBe(false);
  });

  it('is false when TABLINE_CLOUD_URL names another cloud than the one that signed the board in', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(home, signedInAccount(publicKey, entitlementOf(privateKey)));
    expect(isPro(now, home, { TABLINE_CLOUD_URL: 'https://other.example' })).toBe(false);
    expect(isPro(now, home, { TABLINE_CLOUD_URL: 'https://cloud.example/' })).toBe(true);
  });

  it('is false for a signed-out account that still holds an entitlement', () => {
    const home = tempHome();
    const { privateKey, publicKey } = cloudKeys();
    writeAccountFile(home, {
      ...signedInAccount(publicKey, entitlementOf(privateKey)),
      token: null,
    });
    expect(isPro(now, home, {})).toBe(false);
  });
});

describe('the cloud key', () => {
  it('is pinned for the hosted cloud, so a stored key cannot replace it', () => {
    const stored = { ...signedInAccount('stored key', null), cloudUrl: defaultCloudUrl };
    const key = cloudPublicKeyOf({}, stored);
    expect(key).toContain('MCowBQYDK2VwAyEA7iABJdYzlx8q8rEz+X8zW+HPagMnXSObImVlLX4focU=');
    expect(cloudPublicKeyOf({}, null)).toBe(key);
  });

  it('is the stored key for another cloud, and TABLINE_CLOUD_PUBLIC_KEY wins over both', () => {
    const stored = signedInAccount('stored key', null);
    expect(cloudPublicKeyOf({}, stored)).toBe('stored key');
    expect(cloudPublicKeyOf({ TABLINE_CLOUD_PUBLIC_KEY: 'env key' }, stored)).toBe('env key');
    expect(cloudPublicKeyOf({ TABLINE_CLOUD_PUBLIC_KEY: 'env key' }, null)).toBe('env key');
  });
});

describe('cloud addresses', () => {
  it('must use https, except on the loopback', () => {
    expect(isSafeCloudUrl('https://cloud.example')).toBe(true);
    expect(isSafeCloudUrl('http://127.0.0.1:4700')).toBe(true);
    expect(isSafeCloudUrl('http://localhost:4700')).toBe(true);
    expect(isSafeCloudUrl('http://cloud.example')).toBe(false);
    expect(isSafeCloudUrl('ftp://cloud.example')).toBe(false);
    expect(isSafeCloudUrl('not a url')).toBe(false);
  });
});
