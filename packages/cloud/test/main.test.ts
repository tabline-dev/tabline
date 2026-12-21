import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';

const main = fileURLToPath(new URL('../src/main.ts', import.meta.url));

function folder(): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-cloud-main-')));
  onTestFinished(() => {
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}

function runCloud(env: Record<string, string>) {
  return spawnSync(process.execPath, [main], {
    env: { PATH: process.env['PATH'] ?? '', ...env },
    encoding: 'utf8',
    timeout: 10_000,
  });
}

describe('starting the cloud', () => {
  it('refuses to start without its signing key and says why', () => {
    const state = folder();
    const result = runCloud({
      CLOUD_STATE_DIR: state,
      CLOUD_PUBLIC_URL: 'https://cloud.example',
      CLOUD_SIGNING_KEY: join(state, 'missing.pem'),
      SMTP_HOST: '127.0.0.1',
      SMTP_FROM: 'noreply@cloud.example',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^tracker-cloud: CLOUD_SIGNING_KEY .*missing\.pem/);
  });

  it('refuses to start with a setting missing and names it', () => {
    const result = runCloud({ CLOUD_SIGNING_KEY: '/nowhere.pem' });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('tracker-cloud: CLOUD_PUBLIC_URL must be set\n');
  });
});
