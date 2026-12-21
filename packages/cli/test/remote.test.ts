import { createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRemoteConfig, remoteConfigPath, writeRemoteConfig } from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { type RunningRelay, startRelay } from '../../relay/src/relay.ts';
import { createSandbox, type RunOptions, type Sandbox, type TablineResult } from './sandbox.ts';

const secret = 'cli-enroll-secret-0123456789abcdefgh';

async function startTestRelay(sandbox: Sandbox): Promise<RunningRelay> {
  const relay = await startRelay({
    host: '127.0.0.1',
    port: 0,
    stateDir: join(sandbox.root, 'relay'),
    enrollSecret: secret,
    publicHost: 'relay.test',
  });
  onTestFinished(() => relay.close());
  return relay;
}

function tabline(
  sandbox: Sandbox,
  args: readonly string[],
  options?: RunOptions,
): Promise<TablineResult> {
  return sandbox.start(args, options).finished;
}

function secretFile(sandbox: Sandbox, content = `${secret}\n`): string {
  const path = join(sandbox.root, 'secret');
  writeFileSync(path, content);
  return path;
}

function enrolledKey(sandbox: Sandbox): string | undefined {
  const boards = JSON.parse(readFileSync(join(sandbox.root, 'relay', 'boards.json'), 'utf8')) as
    | Record<string, { publicKey: string }>
    | undefined;
  return boards?.['relay.test']?.publicKey;
}

describe('tabline remote connect', () => {
  it('enrolls a new board key with the relay and keeps it in remote.json for the owner only', async () => {
    const sandbox = createSandbox();
    const relay = await startTestRelay(sandbox);
    const result = await tabline(sandbox, [
      'remote',
      'connect',
      `${relay.url}/`,
      '--secret-file',
      secretFile(sandbox),
    ]);
    expect(result).toMatchObject({ status: 0, stderr: '' });
    expect(result.stdout).toContain(`Connected this board to ${relay.url} as relay.test`);
    const config = readRemoteConfig(sandbox.home);
    expect(config).toMatchObject({ relayUrl: relay.url, enabled: true });
    expect(statSync(remoteConfigPath(sandbox.home)).mode & 0o777).toBe(0o600);
    expect(createPublicKey(config?.privateKey ?? '').asymmetricKeyType).toBe('ed25519');
    expect(enrolledKey(sandbox)).toBe(config?.publicKey);
  });

  it('reads the secret from standard input when it is not a terminal', async () => {
    const sandbox = createSandbox();
    const relay = await startTestRelay(sandbox);
    const result = await tabline(sandbox, ['remote', 'connect', relay.url], {
      stdin: `${secret}\n`,
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('Enrollment secret: \n');
    expect(enrolledKey(sandbox)).toBe(readRemoteConfig(sandbox.home)?.publicKey);
  });

  it('keeps nothing when the relay refuses the secret', async () => {
    const sandbox = createSandbox();
    const relay = await startTestRelay(sandbox);
    const result = await tabline(sandbox, [
      'remote',
      'connect',
      relay.url,
      '--secret-file',
      secretFile(sandbox, 'wrong'),
    ]);
    expect(result).toMatchObject({
      status: 1,
      stderr: 'tabline: The relay refused the enrollment secret\n',
    });
    expect(existsSync(remoteConfigPath(sandbox.home))).toBe(false);
  });

  it('says when the relay cannot be reached', async () => {
    const sandbox = createSandbox();
    const result = await tabline(sandbox, [
      'remote',
      'connect',
      'http://127.0.0.1:9',
      '--secret-file',
      secretFile(sandbox),
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^tabline: Could not reach the relay at http:\/\/127\.0\.0\.1:9/);
  });

  it('wants https for a relay that is not on this machine', async () => {
    const sandbox = createSandbox();
    const result = await tabline(sandbox, [
      'remote',
      'connect',
      'http://tracker.example',
      '--secret-file',
      secretFile(sandbox),
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^tabline: The relay URL must start with https:\/\//);
  });

  it('refuses an empty secret', async () => {
    const sandbox = createSandbox();
    const result = await tabline(sandbox, [
      'remote',
      'connect',
      'https://tracker.example',
      '--secret-file',
      secretFile(sandbox, '\n'),
    ]);
    expect(result).toMatchObject({
      status: 1,
      stderr: 'tabline: The enrollment secret is empty\n',
    });
  });
});

describe('tabline remote status and disconnect', () => {
  const config = {
    relayUrl: 'https://tracker.example',
    privateKey: 'private',
    publicKey: 'public',
    enabled: true,
  };

  it('says remote access is not set up', async () => {
    const sandbox = createSandbox();
    expect(await tabline(sandbox, ['remote', 'status'])).toMatchObject({
      status: 0,
      stdout: 'Remote access is not set up. Run tabline remote connect <relay-url>\n',
    });
  });

  it('shows the relay, the switch and whether a board is running', async () => {
    const sandbox = createSandbox();
    writeRemoteConfig(sandbox.home, { ...config, enabled: false });
    expect((await tabline(sandbox, ['remote', 'status'])).stdout).toBe(
      [
        'Relay: https://tracker.example',
        'Remote access: off',
        'Board: not running, so no tunnel is open',
        '',
      ].join('\n'),
    );
  });

  it('forgets the relay', async () => {
    const sandbox = createSandbox();
    writeRemoteConfig(sandbox.home, config);
    expect(await tabline(sandbox, ['remote', 'disconnect'])).toMatchObject({
      status: 0,
      stdout: 'Forgot the relay https://tracker.example; a running board closes its tunnel\n',
    });
    expect(existsSync(remoteConfigPath(sandbox.home))).toBe(false);
    expect((await tabline(sandbox, ['remote', 'disconnect'])).stdout).toBe(
      'Remote access was not set up\n',
    );
  });

  it('explains its usage', async () => {
    const result = await tabline(createSandbox(), ['remote', 'open']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('tabline remote connect <relay-url> [--secret-file <path>]');
  });
});
