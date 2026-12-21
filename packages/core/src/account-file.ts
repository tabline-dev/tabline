import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { type SignedEntitlement, verifyEntitlement } from '@tracker/cloud/entitlement';
import { AccountFileInvalid } from './errors.ts';
import { trackerHome } from './paths.ts';
import type { AccountPlan, CloudAccount } from './types.ts';

export interface StoredAccount {
  readonly cloudUrl: string | null;
  readonly publicKey: string | null;
  readonly token: string | null;
  readonly entitlement: SignedEntitlement | null;
  readonly lastMe: CloudAccount | null;
}

export const signedOutAccount: StoredAccount = {
  cloudUrl: null,
  publicKey: null,
  token: null,
  entitlement: null,
  lastMe: null,
};

const accountPlans: readonly AccountPlan[] = ['free', 'trial', 'pro'];

export function accountFilePath(home: string): string {
  return join(home, 'account.json');
}

export function readAccountFile(home: string): StoredAccount | null {
  const path = accountFilePath(home);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
  if ((statSync(path).mode & 0o777) !== 0o600) chmodSync(path, 0o600);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AccountFileInvalid(path);
  }
  const account = storedAccountOf(parsed);
  if (account === null) throw new AccountFileInvalid(path);
  return account;
}

export function writeAccountFile(home: string, account: StoredAccount): void {
  mkdirSync(home, { recursive: true });
  const pending = join(home, `account.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(pending, `${JSON.stringify(account, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  try {
    renameSync(pending, accountFilePath(home));
  } catch (error) {
    rmSync(pending, { force: true });
    throw error;
  }
}

export const defaultCloudUrl = 'https://cloud.tabline.tech';

const pinnedCloudKeys: Readonly<Record<string, string>> = {
  [defaultCloudUrl]:
    '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA7iABJdYzlx8q8rEz+X8zW+HPagMnXSObImVlLX4focU=\n-----END PUBLIC KEY-----\n',
};

function normalisedUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function cloudUrlOf(env: NodeJS.ProcessEnv, account: StoredAccount | null): string {
  const chosen = env['TABLINE_CLOUD_URL']?.trim() || account?.cloudUrl || defaultCloudUrl;
  return normalisedUrl(chosen);
}

export function cloudPublicKeyOf(
  env: NodeJS.ProcessEnv,
  account: StoredAccount | null,
): string | null {
  const fromEnv = env['TABLINE_CLOUD_PUBLIC_KEY']?.trim();
  if (fromEnv) return fromEnv;
  const pinned = pinnedCloudKeys[cloudUrlOf(env, account)];
  if (pinned !== undefined) return pinned;
  return accountForCloud(account, env).publicKey;
}

export function isSafeCloudUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === 'https:') return true;
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  return parsed.protocol === 'http:' && loopback;
}

export function accountForCloud(
  account: StoredAccount | null,
  env: NodeJS.ProcessEnv,
): StoredAccount {
  const cloudUrl = cloudUrlOf(env, account);
  if (account === null) return { ...signedOutAccount, cloudUrl };
  const sameCloud = account.cloudUrl !== null && normalisedUrl(account.cloudUrl) === cloudUrl;
  return sameCloud ? account : { ...signedOutAccount, cloudUrl };
}

export function isPro(
  now: Date,
  home: string = trackerHome(),
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  let stored: StoredAccount | null;
  try {
    stored = readAccountFile(home);
  } catch {
    return false;
  }
  const account = accountForCloud(stored, env);
  const publicKey = cloudPublicKeyOf(env, stored);
  if (account.token === null || account.entitlement === null || !publicKey) return false;
  const payload = verifyEntitlement(publicKey, account.entitlement, now);
  return payload !== null && payload.plan !== 'free';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function storedAccountOf(value: unknown): StoredAccount | null {
  if (!isRecord(value)) return null;
  const { cloudUrl, publicKey, token, entitlement, lastMe } = value;
  if (!isTextOrNull(cloudUrl) || !isTextOrNull(publicKey) || !isTextOrNull(token)) return null;
  const storedEntitlement =
    entitlement === null || entitlement === undefined ? null : entitlementOf(entitlement);
  if (entitlement !== null && entitlement !== undefined && storedEntitlement === null) return null;
  const storedMe = lastMe === null || lastMe === undefined ? null : cloudAccountOf(lastMe);
  if (lastMe !== null && lastMe !== undefined && storedMe === null) return null;
  return {
    cloudUrl: cloudUrl ?? null,
    publicKey: publicKey ?? null,
    token: token ?? null,
    entitlement: storedEntitlement,
    lastMe: storedMe,
  };
}

function entitlementOf(value: unknown): SignedEntitlement | null {
  if (!isRecord(value)) return null;
  const { payload, signature } = value;
  if (typeof payload !== 'string' || typeof signature !== 'string') return null;
  return { payload, signature };
}

export function cloudAccountOf(value: unknown): CloudAccount | null {
  if (!isRecord(value)) return null;
  const { email, plan, proUntil, payments, plans, sessions } = value;
  const knownPlan = accountPlans.find((candidate) => candidate === plan);
  if (typeof email !== 'string' || knownPlan === undefined || !isTextOrNull(proUntil)) return null;
  if (!Array.isArray(payments) || !Array.isArray(plans) || !Array.isArray(sessions)) return null;
  return {
    email,
    plan: knownPlan,
    proUntil,
    payments: payments as CloudAccount['payments'],
    plans: plans as CloudAccount['plans'],
    sessions: sessions as CloudAccount['sessions'],
  };
}
