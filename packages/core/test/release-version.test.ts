import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installKindOf, isNewerVersion, packageVersion } from '../src/release-version.ts';

function packageFolder(manifest: unknown): string {
  const root = mkdtempSync(join(tmpdir(), 'trk-release-'));
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
  return root;
}

describe('the installed release', () => {
  it('reads its version from the package manifest', () => {
    expect(packageVersion(packageFolder({ name: 'tabline', version: '1.4.2' }))).toBe('1.4.2');
  });

  it('refuses a manifest without a version', () => {
    expect(() => packageVersion(packageFolder({ name: 'tabline' }))).toThrow(/names no version/);
  });

  it('counts a folder with a git repository as a source checkout', () => {
    const root = packageFolder({ version: '0.1.0' });
    mkdirSync(join(root, '.git'));
    expect(installKindOf(root)).toBe('source-checkout');
  });

  it('counts a folder without git as an installed npm package', () => {
    expect(installKindOf(packageFolder({ version: '0.1.0' }))).toBe('npm-package');
  });
});

describe('comparing release versions', () => {
  it('finds a higher patch, minor or major release newer', () => {
    expect(isNewerVersion('0.1.1', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.2.0', '0.1.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '0.9.9')).toBe(true);
  });

  it('compares the parts as numbers, not as text', () => {
    expect(isNewerVersion('0.10.0', '0.9.0')).toBe(true);
    expect(isNewerVersion('0.9.0', '0.10.0')).toBe(false);
  });

  it('does not find the same or an older release newer', () => {
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.1.0', '0.2.0')).toBe(false);
  });

  it('ranks a release above its own prerelease', () => {
    expect(isNewerVersion('1.0.0', '1.0.0-beta.2')).toBe(true);
    expect(isNewerVersion('1.0.0-beta.2', '1.0.0')).toBe(false);
    expect(isNewerVersion('1.0.0-beta.10', '1.0.0-beta.2')).toBe(true);
  });

  it('ignores a version it cannot read', () => {
    expect(isNewerVersion('latest', '0.1.0')).toBe(false);
    expect(isNewerVersion('1.0.0', 'dev')).toBe(false);
  });
});
