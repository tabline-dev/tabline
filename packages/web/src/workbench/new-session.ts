import type { CardSummary, Project, Space } from '@tracker/core/types';
import {
  addProject,
  createCard,
  deleteEmptyCard,
  startSession,
  updateCard,
} from '../api/client.ts';
import { rememberCardLaunch } from './pending-launches.ts';
import { comparablePath } from './spaces.ts';

export function projectAtFolder(projects: readonly Project[], folder: string): Project | null {
  const wanted = comparablePath(folder);
  return projects.find((project) => comparablePath(project.path) === wanted) ?? null;
}

function lastActivityOf(summary: CardSummary): string {
  return summary.latestSession?.lastActivityAt ?? summary.card.updatedAt;
}

function folderOfCard(projects: readonly Project[], summary: CardSummary): string | null {
  const sessionFolder = summary.latestSession?.cwd ?? null;
  if (sessionFolder !== null && sessionFolder !== '') return sessionFolder;
  return projects.find((project) => project.id === summary.card.projectId)?.path ?? null;
}

export function defaultFolderOf(
  projects: readonly Project[],
  space: Space | null,
  cards: readonly CardSummary[],
  activeCardId: number | null = null,
): string {
  const activeCard = cards.find((summary) => summary.card.id === activeCardId);
  const activeFolder = activeCard === undefined ? null : folderOfCard(projects, activeCard);
  if (activeFolder !== null) return activeFolder;
  const firstSpaceFolder = space?.folders[0];
  if (firstSpaceFolder !== undefined) return firstSpaceFolder;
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
  claudeArgs: readonly string[] = [],
  profileId: number | null = null,
): Promise<number> {
  const project =
    progress.project ?? projectAtFolder(projects, folder) ?? (await addProject(folder.trim()));
  progress.project = project;
  const cardId = (await createCard({ projectId: project.id, title: name })).card.id;
  try {
    await updateCard(cardId, { status: 'in_progress' });
    const { target } = await startSession(cardId, null, claudeArgs, profileId);
    rememberCardLaunch(cardId, target);
  } catch (error) {
    await deleteEmptyCard(cardId).catch(() => undefined);
    throw error;
  }
  return cardId;
}
