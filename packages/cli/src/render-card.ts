import { type CardView, type Note, type PlanItem, userAuthor } from '@tracker/core';

export interface RenderOptions {
  readonly recentNotes?: number;
  readonly maxLength?: number;
}

export const truncationMarker = '\n... (truncated, run `trk card show` for the full card)';

export function renderCard(view: CardView, options: RenderOptions = {}): string {
  const doneCount = view.items.filter((item) => item.done).length;
  const notes =
    options.recentNotes === undefined ? view.notes : view.notes.slice(-options.recentNotes);
  const lines = [
    `Tracker card #${String(view.card.id)}: ${view.card.title} [${view.card.status}]`,
    `Project: ${view.project.name} (${view.project.path})`,
    ...(view.card.description === '' ? [] : ['', view.card.description]),
    '',
    view.items.length === 0
      ? 'Plan: empty'
      : `Plan (${String(doneCount)}/${String(view.items.length)} done):`,
    ...view.items.map((item) => `  ${formatPlanItem(item)}`),
    ...(notes.length === 0
      ? []
      : [
          '',
          notes.length < view.notes.length ? 'Recent notes:' : 'Notes:',
          ...notes.map(formatNote),
        ]),
  ];
  return truncate(lines.join('\n'), options.maxLength);
}

export function formatPlanItem(item: PlanItem): string {
  return `[${item.done ? 'x' : ' '}] ${String(item.position)}. ${item.text}`;
}

function formatNote(note: Note): string {
  const when = note.createdAt.slice(0, 16).replace('T', ' ');
  const who = note.author === userAuthor ? 'you' : `session ${note.author.slice(0, 8)}`;
  return `- ${when} UTC ${who}: ${note.body}`;
}

function truncate(rendered: string, maxLength: number | undefined): string {
  if (maxLength === undefined || rendered.length <= maxLength) return rendered;
  return `${rendered.slice(0, maxLength - truncationMarker.length)}${truncationMarker}`;
}
