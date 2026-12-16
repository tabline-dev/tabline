import { isOnPath } from './programs.ts';

export interface Machine {
  readonly platform: NodeJS.Platform;
  readonly env: NodeJS.ProcessEnv;
  readonly isRoot: boolean;
}

export type Command = readonly [string, ...string[]];

interface PackageManager {
  readonly program: string;
  readonly commands: readonly Command[];
}

const linuxPackageManagers: readonly PackageManager[] = [
  {
    program: 'apt-get',
    commands: [
      ['apt-get', 'update'],
      ['apt-get', 'install', '-y', 'tmux'],
    ],
  },
  { program: 'dnf', commands: [['dnf', 'install', '-y', 'tmux']] },
  { program: 'pacman', commands: [['pacman', '-S', '--needed', '--noconfirm', 'tmux']] },
];

export function tmuxInstallCommands(machine: Machine): readonly Command[] | null {
  const { platform, env, isRoot } = machine;
  if (platform === 'darwin') return isOnPath('brew', env) ? [['brew', 'install', 'tmux']] : null;
  if (platform !== 'linux') return null;
  const manager = linuxPackageManagers.find(({ program }) => isOnPath(program, env));
  if (manager === undefined) return null;
  if (isRoot) return manager.commands;
  return isOnPath('sudo', env)
    ? manager.commands.map((command): Command => ['sudo', ...command])
    : null;
}

export function shownCommands(commands: readonly Command[]): string {
  return commands.map((command) => command.join(' ')).join(' && ');
}

export function tmuxAdvice(platform: NodeJS.Platform): string {
  return platform === 'darwin'
    ? 'install Homebrew from https://brew.sh, then run: brew install tmux'
    : "install tmux with this system's package manager";
}
