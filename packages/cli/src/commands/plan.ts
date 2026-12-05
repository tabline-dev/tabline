import { parseArgs } from 'node:util';
import {
  addPlanItem,
  deletePlanItem,
  editPlanItem,
  listPlanItems,
  movePlanItem,
  PlanItemNotFound,
  setPlanItemDone,
  startPlanItem,
} from '@tracker/core';
import { parseOrExplain, parsePositiveInteger } from '../args.ts';
import { authorOf, type Context, resolveCardId } from '../context.ts';
import { UsageError } from '../errors.ts';
import { formatPlanItem } from '../render-card.ts';

const usage = {
  check: 'trk plan check <n> [--card <id>]',
  uncheck: 'trk plan uncheck <n> [--card <id>]',
  start: 'trk plan start <n> [--also] [--card <id>]',
  add: 'trk plan add "<text>" [--card <id>]',
  edit: 'trk plan edit <n> "<text>" [--card <id>]',
  remove: 'trk plan remove <n> [--card <id>]',
  move: 'trk plan move <n> <to> [--card <id>]',
} as const;

export const planUsage = Object.values(usage).join('\n');

const cardOption = { card: { type: 'string' } } as const;

export function runPlanCommand(args: readonly string[], context: Context): number {
  const [subcommand, ...rest] = args;
  switch (subcommand) {
    case 'check':
      return markItem(rest, context, true, usage.check);
    case 'uncheck':
      return markItem(rest, context, false, usage.uncheck);
    case 'start':
      return startItem(rest, context);
    case 'add':
      return addItem(rest, context);
    case 'edit':
      return editItem(rest, context);
    case 'remove':
      return removeItem(rest, context);
    case 'move':
      return moveItem(rest, context);
    default:
      throw new UsageError(`Usage:\n${planUsage}`);
  }
}

function parsePlanArgs(args: readonly string[], itemUsage: string) {
  return parseOrExplain(
    () => parseArgs({ args: [...args], allowPositionals: true, options: cardOption }),
    itemUsage,
  );
}

function markItem(
  args: readonly string[],
  context: Context,
  done: boolean,
  itemUsage: string,
): number {
  const { values, positionals } = parsePlanArgs(args, itemUsage);
  const cardId = resolveCardId(context, values.card, itemUsage);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', itemUsage);
  context.io.out(
    formatPlanItem(setPlanItemDone(context.db, cardId, position, done, authorOf(context))),
  );
  return 0;
}

function startItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { ...cardOption, also: { type: 'boolean' } },
      }),
    usage.start,
  );
  const cardId = resolveCardId(context, values.card, usage.start);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage.start);
  const started = values.also === true ? 'alongside-others' : 'only-this';
  context.io.out(formatPlanItem(startPlanItem(context.db, cardId, position, started)));
  return 0;
}

function addItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.add);
  const itemText = positionals.join(' ').trim();
  if (itemText === '') throw new UsageError(`A plan item needs text\nUsage: ${usage.add}`);
  const cardId = resolveCardId(context, values.card, usage.add);
  context.io.out(formatPlanItem(addPlanItem(context.db, cardId, itemText, authorOf(context))));
  return 0;
}

function editItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.edit);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage.edit);
  const itemText = positionals.slice(1).join(' ').trim();
  if (itemText === '') throw new UsageError(`A plan item needs text\nUsage: ${usage.edit}`);
  const cardId = resolveCardId(context, values.card, usage.edit);
  context.io.out(
    formatPlanItem(editPlanItem(context.db, cardId, position, itemText, authorOf(context))),
  );
  return 0;
}

function removeItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.remove);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage.remove);
  const cardId = resolveCardId(context, values.card, usage.remove);
  const item = listPlanItems(context.db, cardId).find((shown) => shown.position === position);
  if (item === undefined) throw new PlanItemNotFound(cardId, position);
  context.io.out(`Removed ${formatPlanItem(deletePlanItem(context.db, cardId, item.id))}`);
  return 0;
}

function moveItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.move);
  const from = parsePositiveInteger(positionals[0], 'a plan item number', usage.move);
  const to = parsePositiveInteger(positionals[1], 'a plan item number', usage.move);
  const cardId = resolveCardId(context, values.card, usage.move);
  const moved = movePlanItem(context.db, cardId, from, to).find((item) => item.position === to);
  if (moved === undefined) throw new PlanItemNotFound(cardId, to);
  context.io.out(formatPlanItem(moved));
  return 0;
}
