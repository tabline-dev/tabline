import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { TelegramPrerequisites } from '@tracker/core';
import { isJsonObject } from '../http-json.ts';

export const telegramPluginName = 'telegram@claude-plugins-official';

export function telegramPrerequisites(
  env: NodeJS.ProcessEnv,
  userHome: string,
): TelegramPrerequisites {
  return {
    plugin: telegramPluginInstalled(env, userHome),
    bun: bunCandidates(env, userHome).some(isExecutableFile),
  };
}

function claudeConfigFolder(env: NodeJS.ProcessEnv, userHome: string): string {
  const configured = env['CLAUDE_CONFIG_DIR'];
  return configured !== undefined && configured !== '' ? configured : join(userHome, '.claude');
}

function telegramPluginInstalled(env: NodeJS.ProcessEnv, userHome: string): boolean {
  const path = join(claudeConfigFolder(env, userHome), 'plugins', 'installed_plugins.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return false;
  }
  if (!isJsonObject(parsed) || !isJsonObject(parsed['plugins'])) return false;
  const installations = parsed['plugins'][telegramPluginName];
  return Array.isArray(installations) && installations.length > 0;
}

function bunCandidates(env: NodeJS.ProcessEnv, userHome: string): string[] {
  const pathFolders = (env['PATH'] ?? '').split(delimiter).filter((folder) => folder !== '');
  return [
    ...pathFolders.map((folder) => join(folder, 'bun')),
    join(userHome, '.bun', 'bin', 'bun'),
  ];
}

function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
