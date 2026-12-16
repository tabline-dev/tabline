import { packageVersion, TrackerError } from '@tracker/core';
import { boardUsage, runBoardCommand } from './commands/board.ts';
import { cardUsage, runCardCommand } from './commands/card.ts';
import { noteUsage, runNoteCommand } from './commands/note.ts';
import { planUsage, runPlanCommand } from './commands/plan.ts';
import { remoteUsage, runRemoteCommand } from './commands/remote.ts';
import { runRunCommand, runUsage } from './commands/run.ts';
import { runSessionCommand, sessionUsage } from './commands/session.ts';
import { runShareCommand, shareUsage } from './commands/share.ts';
import { runSpaceCommand, spaceUsage } from './commands/space.ts';
import { runSetupCommand, runStartCommand, setupUsage, startUsage } from './commands/start.ts';
import { runUpdateCommand, updateUsage } from './commands/update.ts';
import { openContext } from './context.ts';
import { firstLineOf, LaunchFailed, UsageError } from './errors.ts';
import { runHook } from './hooks/run-hook.ts';
import type { Io } from './io.ts';
import { installStatusLine, statusLineUsage } from './statusline/install-statusline.ts';
import { runStatusLine } from './statusline/run-statusline.ts';

const usage = [
  'Usage:',
  cardUsage,
  planUsage,
  noteUsage,
  shareUsage,
  sessionUsage,
  spaceUsage,
  startUsage,
  setupUsage,
  boardUsage,
  remoteUsage,
  runUsage,
  statusLineUsage,
  updateUsage,
  'trk hook <event>',
  'trk --version',
].join('\n');

const commands = {
  card: runCardCommand,
  plan: runPlanCommand,
  note: runNoteCommand,
  session: runSessionCommand,
  space: runSpaceCommand,
} as const;

export async function run(io: Io): Promise<number> {
  const [group, ...rest] =
    io.argv.length === 0 && io.programName === 'tabline' ? ['start'] : io.argv;
  if (group === 'hook') return runHook(rest, io);
  if (group === 'statusline' && rest.length === 0) return runStatusLine(io);
  if (group === '--version') {
    io.out(`Tabline ${packageVersion()}`);
    return 0;
  }
  if (group === undefined || group === 'help' || group === '--help') {
    io.out(usage);
    return 0;
  }
  try {
    if (group === 'run') return await runRunCommand(rest, io);
    if (group === 'start') return await runStartCommand(rest, io);
    if (group === 'setup') return await runSetupCommand(rest, io);
    if (group === 'board') return await runBoardCommand(rest, io);
    if (group === 'remote') return await runRemoteCommand(rest, io);
    if (group === 'share') return await runShareCommand(rest, io);
    if (group === 'update') return await runUpdateCommand(rest, io);
    if (group === 'statusline') return installStatusLine(rest, io);
    return runCommand(group, rest, io);
  } catch (error) {
    if (
      error instanceof TrackerError ||
      error instanceof UsageError ||
      error instanceof LaunchFailed
    ) {
      io.err(`trk: ${error.message}`);
      return 1;
    }
    io.err(unexpectedFailure(error, io.env['TRK_DEBUG'] === '1'));
    return 2;
  }
}

export function unexpectedFailure(error: unknown, debug: boolean): string {
  if (debug && error instanceof Error && error.stack !== undefined) return `trk: ${error.stack}`;
  return `trk: ${firstLineOf(error)}`;
}

function runCommand(group: string, args: readonly string[], io: Io): number {
  if (!isCommand(group)) throw new UsageError(usage);
  const context = openContext(io);
  try {
    return commands[group](args, context);
  } finally {
    context.db.close();
  }
}

function isCommand(group: string): group is keyof typeof commands {
  return Object.hasOwn(commands, group);
}
