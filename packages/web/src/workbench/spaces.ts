import type { CardSummary, Project, SessionSummary, Space } from '@tracker/core/types';
import { createStoredSetting } from './stored-setting.ts';

function parseSpaceId(raw: string | null): number | null {
  const stored = Number(raw ?? '');
  return Number.isInteger(stored) && stored > 0 ? stored : null;
}

export const spaceSetting = createStoredSetting('tracker.space', parseSpaceId, (spaceId) =>
  spaceId === null ? '' : String(spaceId),
);

export function pathIsInsideFolder(path: string, folder: string): boolean {
  return folder === '/' || path === folder || path.startsWith(`${folder}/`);
}

export function comparablePath(path: string): string {
  const trimmed = path.trim();
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
}

export function pathIsInSpace(path: string, space: Space): boolean {
  const wanted = comparablePath(path);
  return space.folders.some((folder) => pathIsInsideFolder(wanted, folder));
}

export function chosenSpaceOf(
  spaces: readonly Space[] | null,
  spaceId: number | null,
): Space | null {
  return spaces?.find((space) => space.id === spaceId) ?? null;
}

export function projectsInSpace(projects: readonly Project[], space: Space | null): Project[] {
  return space === null
    ? [...projects]
    : projects.filter((project) => pathIsInSpace(project.path, space));
}

export function cardIsInSpace(
  summary: CardSummary,
  projects: readonly Project[],
  space: Space | null,
): boolean {
  if (space === null) return true;
  const project = projects.find((candidate) => candidate.id === summary.card.projectId);
  return project !== undefined && pathIsInSpace(project.path, space);
}

export function spaceShowingCard(
  summary: CardSummary,
  projects: readonly Project[],
  spaces: readonly Space[],
  chosen: Space | null,
): number | null {
  if (cardIsInSpace(summary, projects, chosen)) return chosen?.id ?? null;
  return spaces.find((space) => cardIsInSpace(summary, projects, space))?.id ?? null;
}

export function cardsInSpace(
  cards: readonly CardSummary[],
  projects: readonly Project[],
  space: Space | null,
): readonly CardSummary[] {
  if (space === null) return cards;
  return cards.filter((summary) => cardIsInSpace(summary, projects, space));
}

export function sessionsInSpace(
  sessions: readonly SessionSummary[],
  space: Space | null,
): readonly SessionSummary[] {
  if (space === null) return sessions;
  return sessions.filter((summary) => pathIsInSpace(summary.projectPath, space));
}
