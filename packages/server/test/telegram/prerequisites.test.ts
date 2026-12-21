import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { telegramPrerequisites } from '../../src/telegram/prerequisites.ts';
import { tempFolder } from '../temp-folder.ts';

function installedPlugins(configFolder: string, plugins: Record<string, unknown>): void {
  mkdirSync(join(configFolder, 'plugins'), { recursive: true });
  writeFileSync(
    join(configFolder, 'plugins', 'installed_plugins.json'),
    JSON.stringify({ version: 2, plugins }),
  );
}

function executable(folder: string, name: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), '#!/bin/sh\n');
  chmodSync(join(folder, name), 0o755);
}

const telegramPlugin = 'telegram@claude-plugins-official';

describe('Telegram prerequisites', () => {
  it('finds nothing in an empty home', () => {
    const home = tempFolder('tabline-prereq-');
    expect(telegramPrerequisites({ PATH: '' }, home)).toEqual({ plugin: false, bun: false });
  });

  it('sees the Telegram plugin among the plugins Claude Code installed', () => {
    const home = tempFolder('tabline-prereq-');
    installedPlugins(join(home, '.claude'), { [telegramPlugin]: [{ scope: 'user' }] });
    expect(telegramPrerequisites({ PATH: '' }, home).plugin).toBe(true);
  });

  it('reads installed plugins from CLAUDE_CONFIG_DIR when it is set', () => {
    const home = tempFolder('tabline-prereq-');
    const config = tempFolder('tabline-config-');
    installedPlugins(join(home, '.claude'), { [telegramPlugin]: [{ scope: 'user' }] });
    installedPlugins(config, {});
    expect(telegramPrerequisites({ PATH: '', CLAUDE_CONFIG_DIR: config }, home).plugin).toBe(false);
    installedPlugins(config, { [telegramPlugin]: [{ scope: 'user' }] });
    expect(telegramPrerequisites({ PATH: '', CLAUDE_CONFIG_DIR: config }, home).plugin).toBe(true);
  });

  it('does not count a plugin entry without installations or an unreadable file', () => {
    const home = tempFolder('tabline-prereq-');
    installedPlugins(join(home, '.claude'), { [telegramPlugin]: [] });
    expect(telegramPrerequisites({ PATH: '' }, home).plugin).toBe(false);
    writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), '{broken');
    expect(telegramPrerequisites({ PATH: '' }, home).plugin).toBe(false);
  });

  it('finds bun on PATH', () => {
    const home = tempFolder('tabline-prereq-');
    const bin = join(tempFolder('tabline-bin-'), 'bin');
    executable(bin, 'bun');
    expect(telegramPrerequisites({ PATH: `/nonexistent:${bin}` }, home).bun).toBe(true);
  });

  it('finds bun where its installer puts it', () => {
    const home = tempFolder('tabline-prereq-');
    executable(join(home, '.bun', 'bin'), 'bun');
    expect(telegramPrerequisites({ PATH: '' }, home).bun).toBe(true);
  });

  it('ignores a bun file that cannot be run', () => {
    const home = tempFolder('tabline-prereq-');
    mkdirSync(join(home, '.bun', 'bin'), { recursive: true });
    writeFileSync(join(home, '.bun', 'bin', 'bun'), '');
    expect(telegramPrerequisites({ PATH: '' }, home).bun).toBe(false);
  });
});
