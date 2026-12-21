import { spawnSync } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import {
  getCard,
  getProject,
  getSession,
  type LaunchProfile,
  launchProfileNamed,
  launchProfileOfSession,
  launchProxyOf,
  setSessionLaunchProfile,
} from '@tracker/core';
import type { Launch, Tmux } from '@tracker/server';
import { parseOrExplain, parsePositiveInteger } from '../args.ts';
import { openContext } from '../context.ts';
import { firstLineOf, LaunchFailed, UsageError } from '../errors.ts';
import type { Io } from '../io.ts';
import { shellQuote } from '../shell-quote.ts';
import { parseTmuxEnvironment } from '../tmux-environment.ts';

export const runUsage =
  'tabline run [--card <id>] [--resume <session_id>] [--profile <name>] [--detached] [-- <claude args>]';

const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function runRunCommand(args: readonly string[], io: Io): Promise<number> {
  const separator = args.indexOf('--');
  const ownArgs = separator === -1 ? args : args.slice(0, separator);
  const claudeArgs = separator === -1 ? null : args.slice(separator + 1);
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...ownArgs],
        allowPositionals: true,
        options: {
          card: { type: 'string' },
          resume: { type: 'string' },
          profile: { type: 'string' },
          detached: { type: 'boolean', default: false },
        },
      }),
    runUsage,
  );
  if (positionals.length > 0) {
    throw new UsageError(
      `Unexpected argument ${positionals.join(' ')}: put claude arguments after --\nUsage: ${runUsage}`,
    );
  }
  const resume = values.resume ?? null;
  if (resume !== null && !sessionIdPattern.test(resume)) {
    throw new UsageError(`Expected a Claude session id, got ${resume}\nUsage: ${runUsage}`);
  }
  const {
    attachArgs,
    createTmux,
    LaunchFailure,
    launchSession,
    switchArgs,
    tmuxAvailable,
    withoutOuterSession,
  } = await import('@tracker/server');
  if (!tmuxAvailable(io.env)) {
    throw new UsageError(
      'tabline run needs tmux. Install it (for example `sudo apt install tmux`) and try again.',
    );
  }
  const context = openContext(io);
  const detached = values.detached || !process.stdin.isTTY;
  let launch: Launch;
  try {
    launch = {
      ...launchOf(context.db, io.cwd, values.card, resume, claudeArgs, values.profile),
      keepExitedPane: detached,
    };
  } finally {
    context.db.close();
  }
  const tmux = createTmux(io.env);
  let name: string;
  try {
    name = launchSession(tmux, launch, io.env);
  } catch (error) {
    if (!(error instanceof LaunchFailure)) throw error;
    throw new LaunchFailed(firstLineOf(error), { cause: error });
  }
  if (resume !== null && values.profile !== undefined && launch.profile != null) {
    keepLaunchProfile(io, resume, launch.profile.id);
  }
  if (detached) {
    io.out(`Started ${name}`);
    return 0;
  }
  const plan = planAttach(io.env['TMUX'], tmux, name);
  if (plan.kind === 'print') {
    io.out(plan.message);
    return 0;
  }
  io.out(`Started ${name}`);
  const command = plan.kind === 'switch' ? switchArgs(tmux, name) : attachArgs(tmux, name);
  const result = spawnSync('tmux', command, {
    stdio: 'inherit',
    env: plan.kind === 'switch' ? io.env : withoutOuterSession(io.env),
  });
  return result.status ?? 1;
}

function keepLaunchProfile(io: Io, sessionId: string, profileId: number): void {
  const context = openContext(io);
  try {
    setSessionLaunchProfile(context.db, sessionId, profileId);
  } finally {
    context.db.close();
  }
}

export type AttachPlan =
  | { readonly kind: 'attach' }
  | { readonly kind: 'switch' }
  | { readonly kind: 'print'; readonly message: string };

export function planAttach(
  tmuxVariable: string | undefined,
  tmux: Pick<Tmux, 'baseArgs' | 'socketPath'>,
  name: string,
): AttachPlan {
  if (tmuxVariable === undefined || tmuxVariable === '') return { kind: 'attach' };
  if (parseTmuxEnvironment(tmuxVariable)?.socketPath === tmux.socketPath) {
    return { kind: 'switch' };
  }
  const socketArguments =
    tmux.baseArgs.length === 0 ? '' : ` ${tmux.baseArgs.map(shellQuote).join(' ')}`;
  return {
    kind: 'print',
    message: `Started ${name}. Attach with: tmux${socketArguments} attach -t ${shellQuote(name)}`,
  };
}

function launchOf(
  db: DatabaseSync,
  cwd: string,
  cardOption: string | undefined,
  resume: string | null,
  givenArgs: readonly string[] | null,
  profileName: string | undefined,
): Omit<Launch, 'keepExitedPane'> {
  const session = resume === null ? null : getSession(db, resume);
  const claudeArgs = givenArgs ?? session?.claudeArgs ?? [];
  const proxy = launchProxyOf(db, resume);
  const profile = profileOf(db, session?.id ?? null, profileName);
  const card =
    cardOption === undefined
      ? null
      : getCard(db, parsePositiveInteger(cardOption, 'a card id', runUsage));
  if (session !== null) {
    return {
      cwd: session.cwd ?? getProject(db, session.projectId).path,
      cardId: card?.id ?? session.cardId,
      resume,
      claudeArgs,
      proxy,
      profile,
    };
  }
  if (card !== null) {
    return {
      cwd: getProject(db, card.projectId).path,
      cardId: card.id,
      resume,
      claudeArgs,
      proxy,
      profile,
    };
  }
  return { cwd, cardId: null, resume, claudeArgs, proxy, profile };
}

function profileOf(
  db: DatabaseSync,
  sessionId: string | null,
  profileName: string | undefined,
): LaunchProfile | null {
  if (profileName === undefined) {
    return sessionId === null ? null : launchProfileOfSession(db, sessionId);
  }
  return launchProfileNamed(db, profileName);
}
