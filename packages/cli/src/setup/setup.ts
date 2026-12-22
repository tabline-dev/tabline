import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { trackerHome } from '@tracker/core';
import { firstLineOf } from '../errors.ts';
import type { Io } from '../io.ts';
import {
  isStatusLineMissing,
  statusLineSettingsPath,
  writeTrackerStatusLine,
} from '../statusline/install-statusline.ts';
import {
  installPlugin,
  isOldPluginInstalled,
  isPluginInstalled,
  oldPluginReplacementByHand,
  pluginCommandsByHand,
} from './claude-plugin.ts';
import { isOnPath } from './programs.ts';
import {
  type Command,
  type Machine,
  shownCommands,
  tmuxAdvice,
  tmuxInstallCommands,
} from './tmux-install.ts';

export type SetupQuestion = 'unless-declined' | 'always';

interface SetupTask {
  readonly name: 'tmux' | 'plugin' | 'status-line';
  readonly plan: string;
  readonly done: string;
  readonly byHand: string;
  readonly run: () => string | null;
}

const wslGuide = 'https://learn.microsoft.com/windows/wsl/install';
const claudeInstallGuide = 'https://code.claude.com/docs/en/setup';

export async function runSetup(
  io: Io,
  question: SetupQuestion,
  machine: Machine = thisMachine(io.env),
): Promise<void> {
  if (machine.platform === 'win32') {
    io.out(
      `✗ Windows has no tmux, so the board has no terminals. Run Tabline in WSL 2: ${wslGuide}`,
    );
    return;
  }
  const hasTmux = isOnPath('tmux', io.env);
  const hasClaude = isOnPath('claude', io.env);
  const tmuxCommands = hasTmux ? null : tmuxInstallCommands(machine);
  const tasks = [
    ...(tmuxCommands === null ? [] : [tmuxTask(tmuxCommands, io.env)]),
    ...(hasClaude && !isPluginInstalled(io.env) ? [pluginTask(io.env)] : []),
    ...(hasClaude && isStatusLineMissing(io.env) ? [statusLineTask(io.env)] : []),
  ];
  if (!hasClaude) {
    io.out(`✗ Claude Code is missing. Install it, then run tabline again: ${claudeInstallGuide}`);
  }
  if (!hasTmux && tmuxCommands === null) {
    io.out(`✗ tmux is missing, so the board has no terminals: ${tmuxAdvice(machine.platform)}`);
  }
  if (tasks.length === 0) {
    if (question === 'always' && hasClaude && hasTmux) io.out('✓ Tabline is already set up');
    return;
  }
  const names = tasks.map((task) => task.name);
  const declined = new Set(readDeclined(io.env));
  if (question === 'unless-declined' && names.every((name) => declined.has(name))) {
    if (!hasTmux) io.out('✗ tmux is missing, so the board has no terminals. Run: tabline setup');
    return;
  }
  if (!io.interactive) {
    io.out('Tabline is not fully set up. To finish, run:');
    for (const task of tasks) io.out(`  ${task.byHand}`);
    return;
  }
  io.out('Tabline will:');
  for (const task of tasks) io.out(`  - ${task.plan}`);
  if (!isYes(await io.ask('Continue? [Y/n] '))) {
    writeDeclined(io.env, names);
    io.out('Nothing was changed. Run tabline setup when you want it.');
    return;
  }
  writeDeclined(io.env, []);
  for (const task of tasks) {
    const failure = task.run();
    if (failure === null) io.out(`✓ ${task.done}`);
    else io.err(`✗ ${failure}\n  Run it yourself: ${task.byHand}`);
  }
}

export function thisMachine(env: NodeJS.ProcessEnv): Machine {
  return { platform: process.platform, env, isRoot: process.getuid?.() === 0 };
}

function isYes(answer: string): boolean {
  return /^(y|yes)?$/i.test(answer.trim());
}

function tmuxTask(commands: readonly Command[], env: NodeJS.ProcessEnv): SetupTask {
  const shown = shownCommands(commands);
  return {
    name: 'tmux',
    plan: `install tmux for the terminals: ${shown}`,
    done: 'tmux installed',
    byHand: shown,
    run: () => {
      for (const [program, ...args] of commands) {
        spawnSync(program, args, { env, stdio: 'inherit' });
      }
      return isOnPath('tmux', env) ? null : 'tmux was not installed';
    },
  };
}

function pluginTask(env: NodeJS.ProcessEnv): SetupTask {
  const replacesOldPlugin = isOldPluginInstalled(env);
  return {
    name: 'plugin',
    plan: replacesOldPlugin
      ? 'replace its Claude Code plugin tracker with tabline, the same plugin under its new name'
      : 'add its Claude Code plugin, so sessions keep their cards current',
    done: 'Claude Code plugin installed',
    byHand: replacesOldPlugin ? oldPluginReplacementByHand : pluginCommandsByHand,
    run: () => {
      const failure = installPlugin(env);
      return failure === null ? null : `The plugin was not installed: ${failure}`;
    },
  };
}

function statusLineTask(env: NodeJS.ProcessEnv): SetupTask {
  return {
    name: 'status-line',
    plan: `add its status line to ${statusLineSettingsPath(env)}, so the board sees your usage`,
    done: 'Status line added',
    byHand: 'tabline statusline --install',
    run: () => {
      try {
        writeTrackerStatusLine(env);
        return null;
      } catch (error) {
        return `The status line was not added: ${firstLineOf(error)}`;
      }
    },
  };
}

function declinedPath(env: NodeJS.ProcessEnv): string {
  return join(trackerHome(env), 'setup-declined.json');
}

function readDeclined(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(declinedPath(env), 'utf8'));
    return Array.isArray(parsed) ? parsed.filter((name) => typeof name === 'string') : [];
  } catch {
    return [];
  }
}

function writeDeclined(env: NodeJS.ProcessEnv, names: readonly string[]): void {
  mkdirSync(trackerHome(env), { recursive: true });
  writeFileSync(declinedPath(env), `${JSON.stringify(names)}\n`);
}
