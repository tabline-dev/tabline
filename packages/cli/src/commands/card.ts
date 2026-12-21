import type { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import {
  attachSessionToCard,
  type CardSummary,
  createCard,
  ensureProject,
  findProjectByPath,
  getCardView,
  getSession,
  inTransaction,
  listCardSummaries,
  projectRootOf,
  recordCardContext,
  sessionFilePath,
  setCardStatus,
} from '@tracker/core';
import { parseOrExplain, parsePositiveInteger } from '../args.ts';
import { authorOf, type Context, requireSessionId, resolveCardId } from '../context.ts';
import { UsageError } from '../errors.ts';
import { adviceOnNumbering } from '../numbered-step.ts';
import { renderCard } from '../render-card.ts';

const usage = {
  show: 'tabline card show [<id>]',
  list: 'tabline card list [--all]',
  new: 'tabline card new "<title>" [--item "<text>"]... [--description "<text>"]',
  take: 'tabline card take <id>',
  done: 'tabline card done [<id>]',
} as const;

export const cardUsage = Object.values(usage).join('\n');

export function runCardCommand(args: readonly string[], context: Context): number {
  const [subcommand, ...rest] = args;
  switch (subcommand) {
    case 'show':
      return showCard(rest, context);
    case 'list':
      return listCards(rest, context);
    case 'new':
      return newCard(rest, context);
    case 'take':
      return takeCard(rest, context);
    case 'done':
      return finishCard(rest, context);
    default:
      throw new UsageError(`Usage:\n${cardUsage}`);
  }
}

function showCard(args: readonly string[], context: Context): number {
  const { positionals } = parseOrExplain(
    () => parseArgs({ args: [...args], allowPositionals: true }),
    usage.show,
  );
  const cardId = resolveCardId(context, positionals[0], usage.show);
  context.io.out(
    renderCard(getCardView(context.db, cardId), {
      pathOfFile: (fileId) => sessionFilePath(context.db, fileId),
    }),
  );
  return 0;
}

function listCards(args: readonly string[], context: Context): number {
  const { values } = parseOrExplain(
    () => parseArgs({ args: [...args], options: { all: { type: 'boolean', default: false } } }),
    usage.list,
  );
  const summaries = values.all ? listCardSummaries(context.db) : cardsOfCurrentProject(context);
  context.io.out(summaries.length === 0 ? 'No cards.' : summaries.map(formatSummary).join('\n'));
  return 0;
}

function cardsOfCurrentProject(context: Context): CardSummary[] {
  const projectId =
    context.sessionId === null
      ? findProjectByPath(context.db, projectRootOf(context.io.cwd))?.id
      : getSession(context.db, context.sessionId).projectId;
  return projectId === undefined ? [] : listCardSummaries(context.db, { projectId });
}

function formatSummary(summary: CardSummary): string {
  const progress = `${String(summary.doneCount)}/${String(summary.itemCount)}`;
  return `#${String(summary.card.id)}  ${summary.card.status}  ${progress}  ${summary.card.title}  (${summary.projectName})`;
}

function newCard(args: readonly string[], context: Context): number {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { item: { type: 'string', multiple: true }, description: { type: 'string' } },
      }),
    usage.new,
  );
  const title = positionals.join(' ').trim();
  if (title === '') throw new UsageError(`A card needs a title\nUsage: ${usage.new}`);
  const session = context.sessionId === null ? null : getSession(context.db, context.sessionId);
  const projectId =
    session?.projectId ?? ensureProject(context.db, projectRootOf(context.io.cwd)).id;
  const card = inTransaction(context.db, () => {
    const created = createCard(context.db, {
      projectId,
      title,
      description: values.description ?? '',
      createdBy: session === null ? 'user' : 'agent',
      items: values.item ?? [],
      author: authorOf(context),
    });
    if (session !== null) bindByAgent(context.db, session.id, created.id);
    return created;
  });
  context.io.out(`Created card #${String(card.id)}: ${card.title}`);
  for (const advice of new Set((values.item ?? []).map(adviceOnNumbering))) {
    if (advice !== null) context.io.out(advice);
  }
  return 0;
}

function bindByAgent(db: DatabaseSync, sessionId: string, cardId: number): void {
  inTransaction(db, () => {
    attachSessionToCard(db, sessionId, cardId);
    recordCardContext(db, sessionId, cardId);
  });
}

function takeCard(args: readonly string[], context: Context): number {
  const { positionals } = parseOrExplain(
    () => parseArgs({ args: [...args], allowPositionals: true }),
    usage.take,
  );
  const cardId = parsePositiveInteger(positionals[0], 'a card id', usage.take);
  bindByAgent(context.db, requireSessionId(context), cardId);
  context.io.out(
    renderCard(getCardView(context.db, cardId), {
      pathOfFile: (fileId) => sessionFilePath(context.db, fileId),
    }),
  );
  return 0;
}

function finishCard(args: readonly string[], context: Context): number {
  const { positionals } = parseOrExplain(
    () => parseArgs({ args: [...args], allowPositionals: true }),
    usage.done,
  );
  const card = setCardStatus(
    context.db,
    resolveCardId(context, positionals[0], usage.done),
    'done',
  );
  context.io.out(`Card #${String(card.id)} is done`);
  return 0;
}
