import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  type EntitlementPayload,
  type SignedEntitlement,
  verifyEntitlement,
} from '../src/entitlement.ts';
import { signEntitlement } from '../src/entitlement-signing.ts';

const payload: EntitlementPayload = {
  accountId: 7,
  plan: 'pro',
  proUntil: '2027-03-05T00:00:00.000Z',
  issuedAt: '2027-01-01T00:00:00.000Z',
  expiresAt: '2027-01-08T00:00:00.000Z',
};

const duringIt = new Date('2027-01-02T00:00:00.000Z');

function keys(): { privateKey: KeyObject; publicKeyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { privateKey, publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString() };
}

describe('canonical JSON', () => {
  it('sorts keys at every level and leaves no spaces', () => {
    expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[{"y":2,"z":1}]},"b":1}',
    );
  });
});

describe('verifying an entitlement', () => {
  it('returns the payload of an entitlement signed by the cloud key before it expires', () => {
    const { privateKey, publicKeyPem } = keys();
    const entitlement = signEntitlement(privateKey, payload);
    expect(entitlement.payload).toBe(canonicalJson(payload));
    expect(entitlement.signature).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(verifyEntitlement(publicKeyPem, entitlement, duringIt)).toEqual(payload);
  });

  it('refuses a payload changed after signing', () => {
    const { privateKey, publicKeyPem } = keys();
    const entitlement = signEntitlement(privateKey, payload);
    const tampered: SignedEntitlement = {
      ...entitlement,
      payload: entitlement.payload.replace('2027-03-05', '2099-03-05'),
    };
    expect(verifyEntitlement(publicKeyPem, tampered, duringIt)).toBeNull();
  });

  it('refuses an entitlement signed by another key', () => {
    const { publicKeyPem } = keys();
    const entitlement = signEntitlement(keys().privateKey, payload);
    expect(verifyEntitlement(publicKeyPem, entitlement, duringIt)).toBeNull();
  });

  it('refuses an entitlement once its expiry has passed', () => {
    const { privateKey, publicKeyPem } = keys();
    const entitlement = signEntitlement(privateKey, payload);
    expect(verifyEntitlement(publicKeyPem, entitlement, new Date(payload.expiresAt))).toBeNull();
  });

  it('refuses something that is not a signed entitlement', () => {
    const { privateKey, publicKeyPem } = keys();
    const entitlement = signEntitlement(privateKey, payload);
    for (const given of [
      null,
      'text',
      { payload: entitlement.payload },
      { ...entitlement, signature: 42 },
      { ...entitlement, signature: '' },
    ]) {
      expect(verifyEntitlement(publicKeyPem, given, duringIt)).toBeNull();
    }
  });

  it('refuses a signed payload that is not an entitlement', () => {
    const { privateKey, publicKeyPem } = keys();
    const strange = { ...payload, plan: 'gold' } as unknown as EntitlementPayload;
    expect(verifyEntitlement(publicKeyPem, signEntitlement(privateKey, strange), duringIt)).toBe(
      null,
    );
  });

  it('refuses everything when the public key is not an Ed25519 key', () => {
    const { privateKey } = keys();
    const entitlement = signEntitlement(privateKey, payload);
    expect(verifyEntitlement('not a key', entitlement, duringIt)).toBeNull();
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
    const otherPem = other.export({ type: 'spki', format: 'pem' }).toString();
    expect(verifyEntitlement(otherPem, entitlement, duringIt)).toBeNull();
  });
});
