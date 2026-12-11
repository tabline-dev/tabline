import type { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import {
  addPlanItem,
  cardSessionFactsOf,
  deletePlanItem,
  editPlanItem,
  getCardView,
  listPlanItems,
  listPlanLists,
  movePlanItem,
  type PlanItem,
  PlanItemNotFound,
  planListNamed,
  resumeStep,
  setPlanItemDone,
  setStepStatus,
  startPlanItem,
  stepStatusOf,
  stepsOfList,
  workingListIdOf,
} from '@tracker/core';
import { parseOrExplain, parsePositiveInteger } from '../args.ts';
import { authorOf, type Context, resolveCardId } from '../context.ts';
import { UsageError } from '../errors.ts';
import { formatPlanItem, formatStepWithStatus } from '../render-card.ts';

const usage = {
  check: 'trk plan check <n> [--list <name>] [--card <id>]',
  uncheck: 'trk plan uncheck <n> [--list <name>] [--card <id>]',
  start: 'trk plan start <n> [--also] [--list <name>] [--card <id>]',
  pause: 'trk plan pause <n> [--list <name>] [--card <id>]',
  resume: 'trk plan resume <n> [--list <name>] [--card <id>]',
  add: 'trk plan add "<text>" [--list <name>] [--card <id>]',
  edit: 'trk plan edit <n> "<text>" [--list <name>] [--card <id>]',
  remove: 'trk plan remove <n> [--list <name>] [--card <id>]',
  move: 'trk plan move <n> <to> [--list <name>] [--card <id>]',
  lists: 'trk plan lists [--card <id>]',
} as const;

export const planUsage = Object.values(usage).join('\n');

const cardOption = { card: { type: 'string' }, list: { type: 'string' } } as const;

function listIdOf(db: DatabaseSync, cardId: number, listName: string | undefined): number {
  return listName === undefined
    ? workingListIdOf(db, cardId)
    : planListNamed(db, cardId, listName).id;
}

export function runPlanCommand(args: readonly string[], context: Context): number {
  const [subcommand, ...rest] = args;
  switch (subcommand) {
    case 'check':
      return markItem(rest, context, true, usage.check);
    case 'uncheck':
      return markItem(rest, context, false, usage.uncheck);
    case 'start':
      return startItem(rest, context);
    case 'pause':
      return holdItem(rest, context, 'pause');
    case 'resume':
      return holdItem(rest, context, 'resume');
    case 'add':
      return addItem(rest, context);
    case 'edit':
      return editItem(rest, context);
    case 'remove':
      return removeItem(rest, context);
    case 'move':
      return moveItem(rest, context);
    case 'lists':
      return printLists(rest, context);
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
  const listId = listIdOf(context.db, cardId, values.list);
  context.io.out(
    formatPlanItem(setPlanItemDone(context.db, cardId, position, done, authorOf(context), listId)),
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
  const listId = listIdOf(context.db, cardId, values.list);
  context.io.out(formatPlanItem(startPlanItem(context.db, cardId, position, started, listId)));
  return 0;
}

function holdItem(args: readonly string[], context: Context, hold: 'pause' | 'resume'): number {
  const { values, positionals } = parsePlanArgs(args, usage[hold]);
  const cardId = resolveCardId(context, values.card, usage[hold]);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage[hold]);
  const listId = listIdOf(context.db, cardId, values.list);
  const item = stepsOfList(context.db, cardId, listId).find((shown) => shown.position === position);
  if (item === undefined) throw new PlanItemNotFound(cardId, position);
  const held =
    hold === 'pause'
      ? setStepStatus(context.db, cardId, item.id, 'paused', authorOf(context))
      : resumeStep(context.db, cardId, item.id);
  context.io.out(formatWithStatus(context.db, held));
  return 0;
}

function formatWithStatus(db: DatabaseSync, item: PlanItem): string {
  const session = cardSessionFactsOf(getCardView(db, item.cardId));
  return formatStepWithStatus(item, stepStatusOf(item, session));
}

function addItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.add);
  const itemText = positionals.join(' ').trim();
  if (itemText === '') throw new UsageError(`A plan item needs text\nUsage: ${usage.add}`);
  const cardId = resolveCardId(context, values.card, usage.add);
  const listId = listIdOf(context.db, cardId, values.list);
  context.io.out(
    formatPlanItem(addPlanItem(context.db, cardId, itemText, authorOf(context), { listId })),
  );
  return 0;
}

function editItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.edit);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage.edit);
  const itemText = positionals.slice(1).join(' ').trim();
  if (itemText === '') throw new UsageError(`A plan item needs text\nUsage: ${usage.edit}`);
  const cardId = resolveCardId(context, values.card, usage.edit);
  const listId = listIdOf(context.db, cardId, values.list);
  context.io.out(
    formatPlanItem(editPlanItem(context.db, cardId, position, itemText, authorOf(context), listId)),
  );
  return 0;
}

function removeItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.remove);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage.remove);
  const cardId = resolveCardId(context, values.card, usage.remove);
  const listId = listIdOf(context.db, cardId, values.list);
  const item = stepsOfList(context.db, cardId, listId).find((shown) => shown.position === position);
  if (item === undefined) throw new PlanItemNotFound(cardId, position);
  context.io.out(`Removed ${formatPlanItem(deletePlanItem(context.db, cardId, item.id))}`);
  return 0;
}

function moveItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.move);
  const from = parsePositiveInteger(positionals[0], 'a plan item number', usage.move);
  const to = parsePositiveInteger(positionals[1], 'a plan item number', usage.move);
  const cardId = resolveCardId(context, values.card, usage.move);
  const listId = listIdOf(context.db, cardId, values.list);
  const moved = movePlanItem(context.db, cardId, from, to, listId).find(
    (item) => item.position === to,
  );
  if (moved === undefined) throw new PlanItemNotFound(cardId, to);
  context.io.out(formatPlanItem(moved));
  return 0;
}

function printLists(args: readonly string[], context: Context): number {
  const { values } = parsePlanArgs(args, usage.lists);
  const cardId = resolveCardId(context, values.card, usage.lists);
  const items = listPlanItems(context.db, cardId);
  for (const list of listPlanLists(context.db, cardId)) {
    const steps = items.filter((item) => item.listId === list.id);
    const openCount = steps.filter((item) => !item.done).length;
    const counts = `${String(openCount)} open of ${String(steps.length)}`;
    context.io.out(
      list.working ? `* ${list.name}: ${counts} (working)` : `  ${list.name}: ${counts}`,
    );
  }
  return 0;
}
