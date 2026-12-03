import type { CardSummary, Project } from '@tracker/core/types';
import {
  addProject,
  createCard,
  deleteEmptyCard,
  startSession,
  updateCard,
} from '../api/client.ts';
import { rememberCardLaunch } from './pending-launches.ts';

function comparableFolder(path: string): string {
  const trimmed = path.trim();
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
}

export function projectAtFolder(projects: readonly Project[], folder: string): Project | null {
  const wanted = comparableFolder(folder);
  return projects.find((project) => comparableFolder(project.path) === wanted) ?? null;
}

function lastActivityOf(summary: CardSummary): string {
  return summary.latestSession?.lastActivityAt ?? summary.card.updatedAt;
}

export function defaultFolderOf(
  projects: readonly Project[],
  filterProjectId: number | null,
  cards: readonly CardSummary[],
): string {
  const filtered = projects.find((project) => project.id === filterProjectId);
  if (filtered !== undefined) return filtered.path;
  const latest = cards.reduce<CardSummary | null>(
    (newest, summary) =>
      newest === null || lastActivityOf(summary) > lastActivityOf(newest) ? summary : newest,
    null,
  );
  const latestProject = projects.find((project) => project.id === latest?.card.projectId);
  return (latestProject ?? projects[0])?.path ?? '';
}

export interface NewSessionProgress {
  project: Project | null;
}

export function freshProgress(): NewSessionProgress {
  return { project: null };
}

export async function startNamedSession(
  folder: string,
  name: string,
  projects: readonly Project[],
  progress: NewSessionProgress,
): Promise<number> {
  const project =
    progress.project ?? projectAtFolder(projects, folder) ?? (await addProject(folder.trim()));
  progress.project = project;
  const cardId = (await createCard({ projectId: project.id, title: name })).card.id;
  try {
    await updateCard(cardId, { status: 'in_progress' });
    const { target } = await startSession(cardId, null);
    rememberCardLaunch(cardId, target);
  } catch (error) {
    await deleteEmptyCard(cardId).catch(() => undefined);
    throw error;
  }
  return cardId;
}
