import {
  type Attachment,
  attachmentLine,
  type CardView,
  type Note,
  numberNotes,
  type PlanItem,
  userAuthor,
} from '@tracker/core';

export interface RenderOptions {
  readonly recentNotes?: number;
  readonly maxLength?: number;
}

export const truncationMarker = '\n... (truncated, run `trk card show` for the full card)';

export function renderCard(view: CardView, options: RenderOptions = {}): string {
  const doneCount = view.items.filter((item) => item.done).length;
  const numbered = numberNotes(view.notes);
  const notes = options.recentNotes === undefined ? numbered : numbered.slice(-options.recentNotes);
  const lines = [
    `Tracker card #${String(view.card.id)}: ${view.card.title} [${view.card.status}]`,
    `Project: ${view.project.name} (${view.project.path})`,
    ...(view.card.description === '' ? [] : ['', view.card.description]),
    '',
    view.items.length === 0
      ? 'Plan: empty'
      : `Plan (${String(doneCount)}/${String(view.items.length)} done):`,
    ...view.items.flatMap((item) => [
      `  ${formatPlanItem(item)}`,
      ...attachmentLines(item.attachments, '    '),
    ]),
    ...(notes.length === 0
      ? []
      : [
          '',
          notes.length < view.notes.length ? 'Recent notes:' : 'Notes:',
          ...notes.flatMap(({ note, number }) => [
            formatNote(note, number),
            ...attachmentLines(note.attachments, '  '),
          ]),
        ]),
  ];
  return truncate(lines.join('\n'), options.maxLength);
}

export function formatPlanItem(item: PlanItem): string {
  return `[${item.done ? 'x' : ' '}] ${String(item.position)}. ${item.text}`;
}

function attachmentLines(attachments: readonly Attachment[], indent: string): string[] {
  return attachments.map((attachment) => `${indent}${attachmentLine(attachment)}`);
}

function formatNote(note: Note, number: number): string {
  const when = note.createdAt.slice(0, 16).replace('T', ' ');
  const who = note.author === userAuthor ? 'you' : `session ${note.author.slice(0, 8)}`;
  return `- note ${String(number)}, ${when} UTC, ${who}: ${note.body}`;
}

function truncate(rendered: string, maxLength: number | undefined): string {
  if (maxLength === undefined || rendered.length <= maxLength) return rendered;
  return `${rendered.slice(0, maxLength - truncationMarker.length)}${truncationMarker}`;
}
