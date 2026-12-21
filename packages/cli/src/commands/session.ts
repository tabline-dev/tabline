import { parseArgs } from 'node:util';
import {
  getSession,
  liftPause,
  type Session,
  sessionsOfCard,
  setSessionIcon,
  UsageStillAtLimit,
} from '@tracker/core';
import { parseOrExplain, parsePositiveInteger } from '../args.ts';
import { type Context, requireSessionId } from '../context.ts';
import { UsageError } from '../errors.ts';

const usage = {
  resume: 'tabline session resume [--card <id>] [--force]',
  icon: 'tabline session icon <emoji|none>',
} as const;

export const sessionUsage = Object.values(usage).join('\n');

export function runSessionCommand(args: readonly string[], context: Context): number {
  const [subcommand, ...rest] = args;
  if (subcommand === 'resume') return resumeSession(rest, context);
  if (subcommand === 'icon') return setIcon(rest, context);
  throw new UsageError(`Usage:\n${sessionUsage}`);
}

function sessionToResume(context: Context, cardOption: string | undefined): Session {
  if (cardOption === undefined) return getSession(context.db, requireSessionId(context));
  const cardId = parsePositiveInteger(cardOption, 'a card id', usage.resume);
  const session = sessionsOfCard(context.db, cardId).find(
    (candidate) => candidate.state !== 'ended',
  );
  if (session === undefined) {
    throw new UsageError(`Card #${String(cardId)} has no live session to resume`);
  }
  return session;
}

function resumeSession(args: readonly string[], context: Context): number {
  const { values } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        options: { card: { type: 'string' }, force: { type: 'boolean' } },
        strict: true,
      }),
    usage.resume,
  );
  const session = sessionToResume(context, values.card);
  const card = session.cardId === null ? '' : ` of card #${String(session.cardId)}`;
  if (session.state !== 'paused') {
    context.io.out(`Session ${session.id}${card} is not paused`);
    return 0;
  }
  try {
    liftPause(context.db, session.id, { force: values.force === true });
  } catch (error) {
    if (error instanceof UsageStillAtLimit) {
      throw new UsageError(`${error.message}; pass --force to resume the session anyway`);
    }
    throw error;
  }
  context.io.out(`Resumed session ${session.id}${card}`);
  return 0;
}

function setIcon(args: readonly string[], context: Context): number {
  const [icon, ...extra] = args;
  if (icon === undefined || extra.length > 0) throw new UsageError(`Usage: ${usage.icon}`);
  const session = setSessionIcon(
    context.db,
    requireSessionId(context),
    icon === 'none' ? null : icon,
  );
  context.io.out(
    session.icon === null
      ? `Session ${session.id} has no icon`
      : `Session ${session.id} icon: ${session.icon}`,
  );
  return 0;
}
