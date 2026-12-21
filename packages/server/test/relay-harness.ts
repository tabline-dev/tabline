import { generateKeyPairSync } from 'node:crypto';
import { writeRemoteConfig } from '@tracker/core';
import { expect, onTestFinished, vi } from 'vitest';
import { type RunningRelay, startRelay } from '../../relay/src/relay.ts';
import type { TestServer } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

const secret = 'remote-api-secret-0123456789abcdefgh';

export async function enrolledRelay(): Promise<{
  relay: RunningRelay;
  privateKey: string;
  secret: string;
}> {
  const relay = await startRelay({
    host: '127.0.0.1',
    port: 0,
    stateDir: tempFolder('tabline-relay-state-'),
    enrollSecret: secret,
    publicHost: '127.0.0.1',
  });
  onTestFinished(() => relay.close());
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  await fetch(`${relay.url}/_relay/enroll`, {
    method: 'POST',
    body: JSON.stringify({ secret, publicKey: publicPem }),
  });
  return {
    relay,
    secret,
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

export function configureRemote(
  home: string,
  relayUrl: string,
  privateKey: string,
  enabled = true,
): void {
  writeRemoteConfig(home, { relayUrl, privateKey, publicKey: 'unused', enabled });
}

export async function tunnelOf(board: TestServer, expected: string): Promise<void> {
  await vi.waitFor(
    async () => {
      expect(await board.api('GET', '/api/remote')).toMatchObject({ body: { tunnel: expected } });
    },
    { timeout: 5000, interval: 20 },
  );
}
