import { type KeyObject, sign } from 'node:crypto';
import { canonicalJson, type EntitlementPayload, type SignedEntitlement } from './entitlement.ts';

export function signEntitlement(
  privateKey: KeyObject,
  payload: EntitlementPayload,
): SignedEntitlement {
  const text = canonicalJson(payload);
  return {
    payload: text,
    signature: sign(null, Buffer.from(text, 'utf8'), privateKey).toString('base64url'),
  };
}
