import {
  type Attachment,
  attachmentLine,
  type CardView,
  isSessionAuthor,
  type Note,
  numberNotes,
  type PlanItem,
  type PlanList,
  type StepQueueMark,
  type StepStatus,
  type Substep,
  sharedFileLinksOf,
  stepQueueMarksOfView,
  stepStatusesOfView,
  substepNumber,
  userAuthor,
} from '@tracker/core';

export interface RenderOptions {
  readonly recentNotes?: number;
  readonly maxLength?: number;
  readonly pathOfFile?: (fileId: number) => string | null;
}

export const truncationMarker = '\n... (truncated, run `tabline card show` for the full card)';

export function renderCard(view: CardView, options: RenderOptions = {}): string {
  const numbered = numberNotes(view.notes);
  const notes = options.recentNotes === undefined ? numbered : numbered.slice(-options.recentNotes);
  const lines = [
    `Tracker card #${String(view.card.id)}: ${view.card.title} [${view.card.status}]`,
    `Project: ${view.project.name} (${view.project.path})`,
    ...(view.card.description === '' ? [] : ['', view.card.description]),
    '',
    ...planLines(view),
    ...(notes.length === 0
      ? []
      : [
          '',
          notes.length < view.notes.length ? 'Recent notes:' : 'Notes:',
          ...notes.flatMap(({ note, number }) => [
            formatNote(note, number, view.deviceNames, options.pathOfFile),
            ...attachmentLines(note.attachments, '  '),
          ]),
        ]),
  ];
  return truncate(lines.join('\n'), options.maxLength);
}

function planLines(view: CardView): string[] {
  const working = view.lists.find((list) => list.working);
  const steps = view.items.filter((item) => item.listId === working?.id);
  const others = view.lists.filter((list) => list !== working);
  const doneCount = steps.filter((item) => item.done).length;
  const statuses = stepStatusesOfView(view);
  const queueMarks = stepQueueMarksOfView(view);
  const title =
    others.length === 0 || working === undefined ? 'Plan' : `Plan, list ${working.name}`;
  return [
    steps.length === 0
      ? `${title}: empty`
      : `${title} (${String(doneCount)}/${String(steps.length)} done):`,
    ...steps.flatMap((item) => [
      `  ${formatStepWithStatus(item, statuses.get(item.id) ?? 'waiting')}${queueSuffixOf(queueMarks.get(item.id))}`,
      ...attachmentLines(item.attachments, '    '),
      ...item.substeps.flatMap((substep) => [
        `    ${formatSubstep(item, substep)}`,
        ...attachmentLines(substep.attachments, '      '),
      ]),
    ]),
    ...(others.length === 0 ? [] : [otherListsLine(others, view.items)]),
  ];
}

function otherListsLine(others: readonly PlanList[], items: readonly PlanItem[]): string {
  const summaries = others.map((list) => {
    const openCount = items.filter((item) => item.listId === list.id && !item.done).length;
    return `${list.name} (${String(openCount)} open)`;
  });
  return `Other lists: ${summaries.join(', ')}; reach them with --list <name>`;
}

export function formatPlanItem(item: PlanItem): string {
  return `[${item.done ? 'x' : ' '}] ${String(item.position)}. ${item.text}`;
}

export function formatSubstep(step: Pick<PlanItem, 'position'>, substep: Substep): string {
  return `[${substep.done ? 'x' : ' '}] ${substepNumber(step, substep)}. ${substep.text}`;
}

const statusSuffixes: Readonly<Partial<Record<StepStatus, string>>> = {
  'in-progress': ' (in progress)',
  'needs-you': ' (needs you)',
  paused: ' (paused)',
};

export function formatStepWithStatus(item: PlanItem, status: StepStatus): string {
  return `${formatPlanItem(item)}${statusSuffixes[status] ?? ''}`;
}

function queueSuffixOf(mark: StepQueueMark | undefined): string {
  if (mark?.kind !== 'queued') return '';
  return mark.place === null ? ' (queued)' : ` (queued ${String(mark.place)})`;
}

function attachmentLines(attachments: readonly Attachment[], indent: string): string[] {
  return attachments.map((attachment) => `${indent}${attachmentLine(attachment)}`);
}

function noteAuthor(author: string, deviceNames: CardView['deviceNames']): string {
  if (author === userAuthor) return 'you';
  if (isSessionAuthor(author)) return `session ${author.slice(0, 8)}`;
  return deviceNames?.[author] ?? 'a removed device';
}

function withFilePaths(body: string, pathOfFile: RenderOptions['pathOfFile']): string {
  let named = '';
  let offset = 0;
  for (const { end, fileId } of sharedFileLinksOf(body)) {
    const path = pathOfFile?.(fileId) ?? null;
    named += body.slice(offset, end) + (path === null ? '' : ` (file: ${path})`);
    offset = end;
  }
  return named + body.slice(offset);
}

function formatNote(
  note: Note,
  number: number,
  deviceNames: CardView['deviceNames'],
  pathOfFile: RenderOptions['pathOfFile'],
): string {
  const when = note.createdAt.slice(0, 16).replace('T', ' ');
  const who = noteAuthor(note.author, deviceNames);
  return `- note ${String(number)}, ${when} UTC, ${who}: ${withFilePaths(note.body, pathOfFile)}`;
}

function truncate(rendered: string, maxLength: number | undefined): string {
  if (maxLength === undefined || rendered.length <= maxLength) return rendered;
  return `${rendered.slice(0, maxLength - truncationMarker.length)}${truncationMarker}`;
}
