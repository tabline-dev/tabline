import { mkdirSync, realpathSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { createCard } from './cards.ts';
import * as column from './columns.ts';
import { addNote } from './notes.ts';
import { setPlanItemDone, startPlanItem } from './plan.ts';
import { ensureProject } from './projects.ts';
import { createSpace, findSpaceByName } from './spaces.ts';
import { inTransaction } from './transaction.ts';
import { userAuthor } from './types.ts';

const welcomeDismissedKey = 'tour_welcome_dismissed';
const tourDemoKey = 'tour_demo';
const tourStandInsKey = 'tour_stand_ins';

export const tourCardTitle = 'Try Tabline';
const tourCardTitleBeforeTabline = 'Try the tracker';

const tourCardDescription =
  'A demo card from the guided tour. Its session is a stand-in for Claude: it answers with canned lines and spends no usage.';

const tourSteps = [
  'Open the demo session',
  'Read how the plan works: each line is a step of the work',
  'Send this step to the session and watch it get checked off',
  'Remove the demo from Settings when you are done',
] as const;

const tourNotes = [
  'Notes keep what you and the session decided, so the next session can pick up where this one stopped.',
  'Send a step with its arrow. The session marks it started, works on it, then checks it off.',
] as const;

const tourSpaceNames = ['Tour', 'Tabline tour'] as const;

export interface TourDemo {
  readonly spaceId: number;
  readonly cardId: number;
  readonly projectId: number;
  readonly folder: string;
}

function readSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM setting WHERE key = ?').get(key);
  return row === undefined ? null : column.text(row, 'value');
}

function writeSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function welcomeDismissed(db: DatabaseSync): boolean {
  return readSetting(db, welcomeDismissedKey) === '1';
}

export function setWelcomeDismissed(db: DatabaseSync, dismissed: boolean): void {
  writeSetting(db, welcomeDismissedKey, dismissed ? '1' : '0');
}

function isTourDemo(value: unknown): value is TourDemo {
  if (typeof value !== 'object' || value === null) return false;
  const demo = value as Record<string, unknown>;
  return (
    typeof demo['spaceId'] === 'number' &&
    typeof demo['cardId'] === 'number' &&
    typeof demo['projectId'] === 'number' &&
    typeof demo['folder'] === 'string'
  );
}

function storedTourDemo(db: DatabaseSync): TourDemo | null {
  const stored = readSetting(db, tourDemoKey);
  if (stored === null) return null;
  const parsed: unknown = JSON.parse(stored);
  return isTourDemo(parsed) ? parsed : null;
}

function isTourCard(db: DatabaseSync, demo: TourDemo): boolean {
  const row = db
    .prepare('SELECT 1 FROM card WHERE id = ? AND title IN (?, ?) AND project_id = ?')
    .get(demo.cardId, tourCardTitle, tourCardTitleBeforeTabline, demo.projectId);
  return row !== undefined;
}

function isTourSpace(db: DatabaseSync, demo: TourDemo): boolean {
  const folders = db
    .prepare('SELECT path FROM space_folder WHERE space_id = ?')
    .all(demo.spaceId)
    .map((row) => column.text(row, 'path'));
  return folders.length === 1 && folders[0] === demo.folder;
}

export function tourDemoOf(db: DatabaseSync): TourDemo | null {
  const demo = storedTourDemo(db);
  return demo !== null && isTourCard(db, demo) ? demo : null;
}

function freeSpaceName(db: DatabaseSync): string {
  const free = tourSpaceNames.find((name) => findSpaceByName(db, name) === undefined);
  if (free !== undefined) return free;
  for (let number = 2; ; number += 1) {
    const name = `Tour ${String(number)}`;
    if (findSpaceByName(db, name) === undefined) return name;
  }
}

function createTourCard(db: DatabaseSync, projectId: number): number {
  const card = createCard(db, {
    projectId,
    title: tourCardTitle,
    description: tourCardDescription,
    createdBy: 'user',
    items: [...tourSteps],
  });
  setPlanItemDone(db, card.id, 1, true, userAuthor);
  startPlanItem(db, card.id, 2);
  for (const note of tourNotes) addNote(db, card.id, userAuthor, note);
  return card.id;
}

export function ensureTourDemo(db: DatabaseSync, folder: string): TourDemo {
  mkdirSync(folder, { recursive: true });
  const realFolder = realpathSync(folder);
  return inTransaction(db, () => {
    const project = ensureProject(db, realFolder);
    const stored = storedTourDemo(db);
    const cardId =
      stored !== null && isTourCard(db, stored) ? stored.cardId : createTourCard(db, project.id);
    const spaceId =
      stored !== null && stored.folder === realFolder && isTourSpace(db, stored)
        ? stored.spaceId
        : createSpace(db, { name: freeSpaceName(db), folders: [realFolder] }).id;
    const demo: TourDemo = { spaceId, cardId, projectId: project.id, folder: realFolder };
    writeSetting(db, tourDemoKey, JSON.stringify(demo));
    return demo;
  });
}

export function tourStandInsOf(db: DatabaseSync): readonly string[] {
  const stored = readSetting(db, tourStandInsKey);
  if (stored === null) return [];
  const parsed: unknown = JSON.parse(stored);
  return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === 'string') : [];
}

export function recordTourStandIn(db: DatabaseSync, sessionId: string): void {
  const standIns = tourStandInsOf(db);
  if (standIns.includes(sessionId)) return;
  writeSetting(db, tourStandInsKey, JSON.stringify([...standIns, sessionId]));
}

export function isTourSession(db: DatabaseSync, sessionId: string): boolean {
  return tourStandInsOf(db).includes(sessionId);
}

export function removeTourDemo(db: DatabaseSync): TourDemo | null {
  return inTransaction(db, () => {
    const demo = storedTourDemo(db);
    const standIns = JSON.stringify(tourStandInsOf(db));
    db.prepare(
      'DELETE FROM session_question WHERE session_id IN (SELECT value FROM json_each(?))',
    ).run(standIns);
    db.prepare('DELETE FROM session WHERE id IN (SELECT value FROM json_each(?))').run(standIns);
    db.prepare('DELETE FROM setting WHERE key = ?').run(tourStandInsKey);
    if (demo === null) return null;
    if (isTourCard(db, demo)) db.prepare('DELETE FROM card WHERE id = ?').run(demo.cardId);
    if (isTourSpace(db, demo)) db.prepare('DELETE FROM space WHERE id = ?').run(demo.spaceId);
    db.prepare(
      `DELETE FROM project WHERE id = ?1 AND path = ?2
         AND NOT EXISTS (SELECT 1 FROM card WHERE project_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM session WHERE project_id = ?1)`,
    ).run(demo.projectId, demo.folder);
    db.prepare('DELETE FROM setting WHERE key = ?').run(tourDemoKey);
    return demo;
  });
}
