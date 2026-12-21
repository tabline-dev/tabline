import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { RemoteConfigInvalid } from '../src/errors.ts';
import {
  forgetRemoteConfig,
  type RemoteConfig,
  readRemoteConfig,
  remoteConfigPath,
  writeRemoteConfig,
} from '../src/remote-config.ts';

function tempHome(): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-remote-')));
  onTestFinished(() => {
    rmSync(home, { recursive: true, force: true });
  });
  return home;
}

const config: RemoteConfig = {
  relayUrl: 'https://tracker.example',
  privateKey: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
  publicKey: '-----BEGIN PUBLIC KEY-----\ndef\n-----END PUBLIC KEY-----\n',
  enabled: true,
};

describe('remote access settings', () => {
  it('keeps them in remote.json inside the tracker home', () => {
    expect(remoteConfigPath('/tmp/tabline')).toBe('/tmp/tabline/remote.json');
  });

  it('reads nothing before remote access is set up', () => {
    expect(readRemoteConfig(tempHome())).toBeNull();
  });

  it('writes the settings readable by their owner only and reads them back', () => {
    const home = tempHome();
    writeRemoteConfig(home, config);
    expect(statSync(remoteConfigPath(home)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(remoteConfigPath(home), 'utf8'))).toEqual(config);
    expect(readRemoteConfig(home)).toEqual(config);
  });

  it('names the file when its contents are not remote access settings', () => {
    const home = tempHome();
    writeFileSync(remoteConfigPath(home), JSON.stringify({ relayUrl: 'https://x' }));
    expect(() => readRemoteConfig(home)).toThrow(RemoteConfigInvalid);
    expect(() => readRemoteConfig(home)).toThrow(/remote\.json/);
  });

  it('forgets the settings and says whether there were any', () => {
    const home = tempHome();
    writeRemoteConfig(home, config);
    expect(forgetRemoteConfig(home)).toBe(true);
    expect(readRemoteConfig(home)).toBeNull();
    expect(forgetRemoteConfig(home)).toBe(false);
  });
});
