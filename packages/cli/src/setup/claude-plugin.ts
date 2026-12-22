import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { packageRoot } from '@tracker/core';
import { shellQuote } from '../shell-quote.ts';

const pluginId = 'tabline@tabline';
const oldPluginId = 'tracker@tracker';
const oldMarketplace = 'tracker';

function installedPluginsPath(env: NodeJS.ProcessEnv): string {
  const configured = env['CLAUDE_CONFIG_DIR'];
  const folder =
    configured === undefined || configured === ''
      ? join(env['HOME'] ?? homedir(), '.claude')
      : configured;
  return join(folder, 'plugins', 'installed_plugins.json');
}

export function isPluginInstalled(env: NodeJS.ProcessEnv): boolean {
  return hasInstallation(env, pluginId);
}

export function isOldPluginInstalled(env: NodeJS.ProcessEnv): boolean {
  return hasInstallation(env, oldPluginId);
}

function hasInstallation(env: NodeJS.ProcessEnv, id: string): boolean {
  try {
    const parsed = JSON.parse(readFileSync(installedPluginsPath(env), 'utf8')) as {
      readonly plugins?: Readonly<Record<string, unknown>>;
    } | null;
    const installations = parsed?.plugins?.[id];
    return Array.isArray(installations) && installations.length > 0;
  } catch {
    return false;
  }
}

export const pluginCommandsByHand = `claude plugin marketplace add ${shellQuote(packageRoot)} && claude plugin install ${pluginId}`;

export const oldPluginReplacementByHand = `claude plugin uninstall ${oldPluginId} && claude plugin marketplace remove ${oldMarketplace} && ${pluginCommandsByHand}`;

export function installPlugin(env: NodeJS.ProcessEnv): string | null {
  if (isOldPluginInstalled(env)) {
    const uninstallFailure = runClaude(['plugin', 'uninstall', oldPluginId], env);
    if (uninstallFailure !== null) return uninstallFailure;
    runClaude(['plugin', 'marketplace', 'remove', oldMarketplace], env);
  }
  const addFailure = runClaude(['plugin', 'marketplace', 'add', packageRoot], env);
  const installFailure = runClaude(['plugin', 'install', pluginId], env);
  return installFailure === null ? null : (addFailure ?? installFailure);
}

function runClaude(args: readonly string[], env: NodeJS.ProcessEnv): string | null {
  const result = spawnSync('claude', args, {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error !== undefined) return result.error.message;
  if (result.status === 0) return null;
  const output = `${result.stderr}\n${result.stdout}`.trim();
  return output.split('\n')[0] ?? `exit ${String(result.status)}`;
}
