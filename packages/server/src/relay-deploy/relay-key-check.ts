import { createPrivateKey, type KeyObject } from 'node:crypto';
import { nonceHeader, signatureHeader, verifyPath } from '@tracker/relay/protocol';
import { proveToRelay } from '../connector.ts';

const verifyWaitMs = 10_000;

export type KeyStanding = 'known' | 'unknown' | 'cannot-tell';

export async function boardKeyStanding(
  relayUrl: string,
  privateKeyPem: string,
  signal: AbortSignal,
): Promise<KeyStanding> {
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(privateKeyPem);
  } catch {
    return 'unknown';
  }
  const proof = await proveToRelay(relayUrl, new URL(relayUrl).hostname, privateKey, signal);
  const response = await fetch(new URL(verifyPath, relayUrl), {
    headers: { [nonceHeader]: proof.nonce, [signatureHeader]: proof.signature },
    signal: AbortSignal.any([signal, AbortSignal.timeout(verifyWaitMs)]),
  });
  if (response.status === 204) return 'known';
  if (response.status === 403) return 'unknown';
  if (response.status === 404) return 'cannot-tell';
  throw new Error(`The relay answered ${String(response.status)} when the board checked its key`);
}
