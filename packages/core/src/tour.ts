import { mkdirSync, realpathSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { cardExists, createCard } from './cards.ts';
import * as column from './columns.ts';
import { addNote } from './notes.ts';
import { setPlanItemDone, startPlanItem } from './plan.ts';
import { ensureProject } from './projects.ts';
import { createSpace, findSpaceByName } from './spaces.ts';
import { inTransaction } from './transaction.ts';
import { userAuthor } from './types.ts';

const welcomeDismissedKey = 'tour_welcome_dismissed';
const tourDemoKey = 'tour_demo';

export const tourCardTitle = 'Try the tracker';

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

const tourSpaceNames = ['Tour', 'Tracker tour'] as const;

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

export function tourDemoOf(db: DatabaseSync): TourDemo | null {
  const demo = storedTourDemo(db);
  return demo !== null && cardExists(db, demo.cardId) ? demo : null;
}

function spaceExists(db: DatabaseSync, spaceId: number): boolean {
  return db.prepare('SELECT 1 FROM space WHERE id = ?').get(spaceId) !== undefined;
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
    const stored = tourDemoOf(db);
    const cardId = stored?.cardId ?? createTourCard(db, project.id);
    const spaceId =
      stored !== null && spaceExists(db, stored.spaceId)
        ? stored.spaceId
        : createSpace(db, { name: freeSpaceName(db), folders: [realFolder] }).id;
    const demo: TourDemo = { spaceId, cardId, projectId: project.id, folder: realFolder };
    writeSetting(db, tourDemoKey, JSON.stringify(demo));
    return demo;
  });
}

export function isTourSession(db: DatabaseSync, sessionId: string): boolean {
  const demo = tourDemoOf(db);
  if (demo === null) return false;
  const row = db.prepare('SELECT card_id FROM session WHERE id = ?').get(sessionId);
  return row !== undefined && column.nullableInteger(row, 'card_id') === demo.cardId;
}

export function removeTourDemo(db: DatabaseSync): TourDemo | null {
  return inTransaction(db, () => {
    const demo = storedTourDemo(db);
    if (demo === null) return null;
    db.prepare(
      'DELETE FROM session_question WHERE session_id IN (SELECT id FROM session WHERE card_id = ?)',
    ).run(demo.cardId);
    db.prepare('DELETE FROM session WHERE card_id = ?').run(demo.cardId);
    db.prepare('DELETE FROM card WHERE id = ?').run(demo.cardId);
    db.prepare('DELETE FROM space WHERE id = ?').run(demo.spaceId);
    db.prepare(
      `DELETE FROM project WHERE id = ?1
         AND NOT EXISTS (SELECT 1 FROM card WHERE project_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM session WHERE project_id = ?1)`,
    ).run(demo.projectId);
    db.prepare('DELETE FROM setting WHERE key = ?').run(tourDemoKey);
    return demo;
  });
}
