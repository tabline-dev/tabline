import type { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import {
  addPlanItem,
  addPlanList,
  addSubstep,
  cardSessionFactsOf,
  deletePlanItem,
  deleteSubstep,
  editPlanItem,
  editSubstep,
  getCardView,
  listPlanItems,
  listPlanLists,
  movePlanItem,
  moveSubstep,
  type PlanItem,
  PlanItemNotFound,
  planListNamed,
  queueSteps,
  resumeStep,
  type Substep,
  setPlanItemDone,
  setStepStatus,
  setSubstepDone,
  setWorkingList,
  startPlanItem,
  stepStatusOf,
  stepsOfList,
  substepAt,
  substepNumber,
  workingListIdOf,
} from '@tracker/core';
import { type PlanNumber, parseOrExplain, parsePlanNumber, parsePositiveInteger } from '../args.ts';
import { authorOf, type Context, resolveCardId } from '../context.ts';
import { UsageError } from '../errors.ts';
import { adviceOnNumbering, stageNeedsList, stageSharedWith } from '../numbered-step.ts';
import { formatPlanItem, formatStepWithStatus, formatSubstep } from '../render-card.ts';

const usage = {
  check: 'tabline plan check <n|n.m> [--list <name>] [--card <id>]',
  uncheck: 'tabline plan uncheck <n|n.m> [--list <name>] [--card <id>]',
  start: 'tabline plan start <n> [--also] [--list <name>] [--card <id>]',
  queue: 'tabline plan queue <n> [<n> ...] [--list <name>] [--card <id>]',
  pause: 'tabline plan pause <n> [--list <name>] [--card <id>]',
  resume: 'tabline plan resume <n> [--list <name>] [--card <id>]',
  add: 'tabline plan add "<text>" [--under <n>] [--list <name>] [--card <id>]',
  edit: 'tabline plan edit <n|n.m> "<text>" [--list <name>] [--card <id>]',
  remove: 'tabline plan remove <n|n.m> [--list <name>] [--card <id>]',
  move: 'tabline plan move <n|n.m> <to> [--list <name>] [--card <id>]',
  lists: 'tabline plan lists [--card <id>]',
  addList: 'tabline plan add-list "<name>" [--card <id>]',
  workOn: 'tabline plan work-on "<list name>" [--card <id>]',
} as const;

export const planUsage = Object.values(usage).join('\n');

const cardOption = { card: { type: 'string' }, list: { type: 'string' } } as const;

function listIdOf(db: DatabaseSync, cardId: number, listName: string | undefined): number {
  return listName === undefined
    ? workingListIdOf(db, cardId)
    : planListNamed(db, cardId, listName).id;
}

function stepAt(db: DatabaseSync, cardId: number, position: number, listId: number): PlanItem {
  const item = stepsOfList(db, cardId, listId).find((shown) => shown.position === position);
  if (item === undefined) throw new PlanItemNotFound(cardId, position);
  return item;
}

function substepOf(
  db: DatabaseSync,
  cardId: number,
  number: PlanNumber,
  listId: number,
): Substep | null {
  return number.substep === null
    ? null
    : substepAt(db, cardId, number.step, number.substep, listId);
}

function formatStepWithSubsteps(item: PlanItem): string {
  return [
    formatPlanItem(item),
    ...item.substeps.map((substep) => `  ${formatSubstep(item, substep)}`),
  ].join('\n');
}

function formatMarked(item: PlanItem): string {
  const open = item.substeps.filter((substep) => !substep.done);
  if (!item.done || open.length === 0) return formatPlanItem(item);
  const numbers = open.map((substep) => substepNumber(item, substep)).join(', ');
  return `${formatPlanItem(item)}\nSub-steps still open: ${numbers}`;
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
    case 'queue':
      return queueItems(rest, context);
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
    case 'add-list':
      return addList(rest, context);
    case 'work-on':
      return workOnList(rest, context);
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
  const number = parsePlanNumber(positionals[0], itemUsage);
  const listId = listIdOf(context.db, cardId, values.list);
  const by = authorOf(context);
  const substep = substepOf(context.db, cardId, number, listId);
  context.io.out(
    substep === null
      ? formatMarked(setPlanItemDone(context.db, cardId, number.step, done, by, listId))
      : formatSubstep(
          { position: number.step },
          setSubstepDone(context.db, cardId, substep.id, done, by),
        ),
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
  context.io.out(
    formatStepWithSubsteps(
      startPlanItem(context.db, cardId, position, started, listId, authorOf(context)),
    ),
  );
  return 0;
}

function queueItems(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.queue);
  const cardId = resolveCardId(context, values.card, usage.queue);
  const numbers = positionals.length === 0 ? [undefined] : positionals;
  const positions = numbers.map((number) =>
    parsePositiveInteger(number, 'a plan item number', usage.queue),
  );
  const listId = listIdOf(context.db, cardId, values.list);
  for (const item of queueSteps(context.db, cardId, positions, listId)) {
    context.io.out(formatPlanItem(item));
  }
  return 0;
}

function holdItem(args: readonly string[], context: Context, hold: 'pause' | 'resume'): number {
  const { values, positionals } = parsePlanArgs(args, usage[hold]);
  const cardId = resolveCardId(context, values.card, usage[hold]);
  const position = parsePositiveInteger(positionals[0], 'a plan item number', usage[hold]);
  const listId = listIdOf(context.db, cardId, values.list);
  const item = stepAt(context.db, cardId, position, listId);
  const held =
    hold === 'pause'
      ? setStepStatus(context.db, cardId, item.id, 'paused', authorOf(context))
      : resumeStep(context.db, cardId, item.id, authorOf(context));
  context.io.out(formatWithStatus(context.db, held));
  return 0;
}

function formatWithStatus(db: DatabaseSync, item: PlanItem): string {
  const session = cardSessionFactsOf(getCardView(db, item.cardId));
  return formatStepWithStatus(item, stepStatusOf(item, session));
}

function addItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { ...cardOption, under: { type: 'string' } },
      }),
    usage.add,
  );
  const itemText = positionals.join(' ').trim();
  if (itemText === '') throw new UsageError(`A plan item needs text\nUsage: ${usage.add}`);
  const cardId = resolveCardId(context, values.card, usage.add);
  const listId = listIdOf(context.db, cardId, values.list);
  const by = authorOf(context);
  if (values.under === undefined) {
    const shown = stepsOfList(context.db, cardId, listId).map((item) => item.text);
    const sharedStage = context.sessionId === null ? null : stageSharedWith(itemText, shown);
    if (sharedStage !== null) throw new UsageError(stageNeedsList(sharedStage));
    context.io.out(formatPlanItem(addPlanItem(context.db, cardId, itemText, by, { listId })));
    const advice = adviceOnNumbering(itemText);
    if (advice !== null) context.io.out(advice);
    return 0;
  }
  const position = parsePositiveInteger(values.under, 'a plan item number', usage.add);
  const step = stepAt(context.db, cardId, position, listId);
  context.io.out(formatSubstep(step, addSubstep(context.db, cardId, step.id, itemText, by)));
  return 0;
}

function editItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.edit);
  const number = parsePlanNumber(positionals[0], usage.edit);
  const itemText = positionals.slice(1).join(' ').trim();
  if (itemText === '') throw new UsageError(`A plan item needs text\nUsage: ${usage.edit}`);
  const cardId = resolveCardId(context, values.card, usage.edit);
  const listId = listIdOf(context.db, cardId, values.list);
  const by = authorOf(context);
  const substep = substepOf(context.db, cardId, number, listId);
  context.io.out(
    substep === null
      ? formatPlanItem(editPlanItem(context.db, cardId, number.step, itemText, by, listId))
      : formatSubstep(
          { position: number.step },
          editSubstep(context.db, cardId, substep.id, itemText, by),
        ),
  );
  return 0;
}

function removeItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.remove);
  const number = parsePlanNumber(positionals[0], usage.remove);
  const cardId = resolveCardId(context, values.card, usage.remove);
  const listId = listIdOf(context.db, cardId, values.list);
  const substep = substepOf(context.db, cardId, number, listId);
  const by = authorOf(context);
  const removed =
    substep === null
      ? formatPlanItem(
          deletePlanItem(
            context.db,
            cardId,
            stepAt(context.db, cardId, number.step, listId).id,
            by,
          ),
        )
      : formatSubstep({ position: number.step }, deleteSubstep(context.db, cardId, substep.id, by));
  context.io.out(`Removed ${removed}`);
  return 0;
}

function moveItem(args: readonly string[], context: Context): number {
  const { values, positionals } = parsePlanArgs(args, usage.move);
  const from = parsePlanNumber(positionals[0], usage.move);
  const to = parsePlanNumber(positionals[1], usage.move);
  const cardId = resolveCardId(context, values.card, usage.move);
  const listId = listIdOf(context.db, cardId, values.list);
  const substep = substepOf(context.db, cardId, from, listId);
  if (substep !== null || to.substep !== null) {
    if (substep === null || to.substep === null || to.step !== from.step) {
      throw new UsageError(
        `A sub-step moves only within its step: tabline plan move 3.2 3.1\nUsage: ${usage.move}`,
      );
    }
    const placed = moveSubstep(context.db, cardId, substep.id, to.substep, authorOf(context));
    context.io.out(formatSubstep({ position: from.step }, placed));
    return 0;
  }
  const moved = movePlanItem(
    context.db,
    cardId,
    from.step,
    to.step,
    listId,
    authorOf(context),
  ).find((item) => item.position === to.step);
  if (moved === undefined) throw new PlanItemNotFound(cardId, to.step);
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

function parseListName(args: readonly string[], listUsage: string) {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { card: { type: 'string' } },
      }),
    listUsage,
  );
  const name = positionals.join(' ').trim();
  if (name === '') throw new UsageError(`A list needs a name\nUsage: ${listUsage}`);
  return { name, card: values.card };
}

function addList(args: readonly string[], context: Context): number {
  const { name, card } = parseListName(args, usage.addList);
  const cardId = resolveCardId(context, card, usage.addList);
  const list = addPlanList(context.db, cardId, name, authorOf(context));
  context.io.out(`Added list ${list.name}. Add its steps with --list "${list.name}"`);
  return 0;
}

function workOnList(args: readonly string[], context: Context): number {
  const { name, card } = parseListName(args, usage.workOn);
  const cardId = resolveCardId(context, card, usage.workOn);
  const list = planListNamed(context.db, cardId, name);
  if (!list.working) {
    const current = stepsOfList(context.db, cardId, workingListIdOf(context.db, cardId));
    if (current.some((item) => item.awaitingSend && !item.done)) {
      throw new UsageError(
        `The working list has steps the user queued for sending, so it stays. Use --list "${list.name}" instead`,
      );
    }
    setWorkingList(context.db, cardId, list.id);
  }
  context.io.out(`Working list: ${list.name}`);
  return 0;
}
