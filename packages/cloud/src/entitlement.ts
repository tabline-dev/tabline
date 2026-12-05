import { createPublicKey, type KeyObject, verify } from 'node:crypto';

export type AccountPlan = 'free' | 'trial' | 'pro';

export interface EntitlementPayload {
  readonly accountId: number;
  readonly plan: AccountPlan;
  readonly proUntil: string | null;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface SignedEntitlement {
  readonly payload: string;
  readonly signature: string;
}

const accountPlans: readonly AccountPlan[] = ['free', 'trial', 'pro'];

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortedKeys(value));
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return Object.fromEntries(entries.map(([key, entry]) => [key, sortedKeys(entry)]));
}

export function verifyEntitlement(
  publicKeyPem: string,
  entitlement: unknown,
  now: Date,
): EntitlementPayload | null {
  const key = ed25519PublicKeyOf(publicKeyPem);
  if (key === null || !isSignedEntitlement(entitlement)) return null;
  const signature = Buffer.from(entitlement.signature, 'base64url');
  if (signature.length === 0) return null;
  if (!verify(null, Buffer.from(entitlement.payload, 'utf8'), key, signature)) return null;
  const payload = payloadOf(entitlement.payload);
  if (payload === null) return null;
  return Date.parse(payload.expiresAt) > now.getTime() ? payload : null;
}

function ed25519PublicKeyOf(pem: string): KeyObject | null {
  try {
    const key = createPublicKey(pem);
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

function isSignedEntitlement(value: unknown): value is SignedEntitlement {
  if (typeof value !== 'object' || value === null) return false;
  if (!('payload' in value) || !('signature' in value)) return false;
  return typeof value.payload === 'string' && typeof value.signature === 'string';
}

function payloadOf(text: string): EntitlementPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const fields = parsed as Readonly<Record<string, unknown>>;
  const { accountId, plan, proUntil, issuedAt, expiresAt } = fields;
  if (typeof accountId !== 'number' || !Number.isInteger(accountId)) return null;
  const knownPlan = accountPlans.find((candidate) => candidate === plan);
  if (knownPlan === undefined) return null;
  if (proUntil !== null && !isTime(proUntil)) return null;
  if (!isTime(issuedAt) || !isTime(expiresAt)) return null;
  return { accountId, plan: knownPlan, proUntil, issuedAt, expiresAt };
}

function isTime(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}
