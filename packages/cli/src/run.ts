import { TrackerError } from '@tracker/core';
import { boardUsage, runBoardCommand } from './commands/board.ts';
import { cardUsage, runCardCommand } from './commands/card.ts';
import { noteUsage, runNoteCommand } from './commands/note.ts';
import { planUsage, runPlanCommand } from './commands/plan.ts';
import { runRunCommand, runUsage } from './commands/run.ts';
import { openContext } from './context.ts';
import { UsageError } from './errors.ts';
import { runHook } from './hooks/run-hook.ts';
import type { Io } from './io.ts';

const usage = [
  'Usage:',
  cardUsage,
  planUsage,
  noteUsage,
  boardUsage,
  runUsage,
  'trk hook <event>',
].join('\n');

const commands = {
  card: runCardCommand,
  plan: runPlanCommand,
  note: runNoteCommand,
} as const;

export async function run(io: Io): Promise<number> {
  const [group, ...rest] = io.argv;
  if (group === 'hook') return runHook(rest, io);
  if (group === undefined || group === 'help' || group === '--help') {
    io.out(usage);
    return 0;
  }
  try {
    if (group === 'run') return await runRunCommand(rest, io);
    if (group === 'board') return await runBoardCommand(rest, io);
    return runCommand(group, rest, io);
  } catch (error) {
    if (error instanceof TrackerError || error instanceof UsageError) {
      io.err(error.message);
      return 1;
    }
    throw error;
  }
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
