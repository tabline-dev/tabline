import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { cardExists, createCard, getCard } from '../src/cards.ts';
import { listNotes } from '../src/notes.ts';
import { listPlanItems } from '../src/plan.ts';
import { ensureProject, listProjects } from '../src/projects.ts';
import { getSession, isTracked, recordSession } from '../src/sessions.ts';
import { createSpace, getSpace, listSpaces } from '../src/spaces.ts';
import {
  ensureTourDemo,
  isTourSession,
  recordTourStandIn,
  removeTourDemo,
  setWelcomeDismissed,
  tourCardTitle,
  tourDemoOf,
  welcomeDismissed,
} from '../src/tour.ts';
import { tempDatabase } from './temp-database.ts';

function tourFolder(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-tour-')));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return join(root, 'tour');
}

describe('the welcome', () => {
  it('is shown until someone dismisses it, and can be shown again', () => {
    const db = tempDatabase();
    expect(welcomeDismissed(db)).toBe(false);
    setWelcomeDismissed(db, true);
    expect(welcomeDismissed(db)).toBe(true);
    setWelcomeDismissed(db, false);
    expect(welcomeDismissed(db)).toBe(false);
  });
});

describe('the tour demo', () => {
  it('does not exist until the tour makes it', () => {
    expect(tourDemoOf(tempDatabase())).toBeNull();
  });

  it('makes a Tour space on its own folder with a card that explains itself', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const demo = ensureTourDemo(db, folder);
    expect(existsSync(folder)).toBe(true);
    expect(getSpace(db, demo.spaceId)).toMatchObject({ name: 'Tour', folders: [folder] });
    expect(demo.folder).toBe(folder);
    const items = listPlanItems(db, demo.cardId);
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.length).toBeLessThanOrEqual(4);
    expect(items.filter((item) => item.done)).toHaveLength(1);
    expect(items.filter((item) => !item.done && item.startedAt !== null)).toHaveLength(1);
    expect(items.filter((item) => !item.done && item.startedAt === null).length).toBeGreaterThan(0);
    expect(listNotes(db, demo.cardId).length).toBeGreaterThan(0);
    expect(tourDemoOf(db)).toEqual(demo);
  });

  it('reuses the demo it already made', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const first = ensureTourDemo(db, folder);
    expect(ensureTourDemo(db, folder)).toEqual(first);
    expect(listSpaces(db)).toHaveLength(1);
    expect(listProjects(db)).toHaveLength(1);
  });

  it('makes the space again when someone deleted it, keeping the card', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const first = ensureTourDemo(db, folder);
    db.prepare('DELETE FROM space WHERE id = ?').run(first.spaceId);
    const second = ensureTourDemo(db, folder);
    expect(second.cardId).toBe(first.cardId);
    expect(getSpace(db, second.spaceId).name).toBe('Tour');
  });

  it('names its space differently when the user already has a Tour space', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    createSpace(db, { name: 'Tour', folders: [tmpdir()] });
    expect(getSpace(db, ensureTourDemo(db, folder).spaceId).name).toBe('Tabline tour');
  });

  it('knows its stand-in sessions and not a real session linked to its card', () => {
    const db = tempDatabase();
    const demo = ensureTourDemo(db, tourFolder());
    const sighting = { tmuxTarget: null, tmuxSocket: null, tmuxServerPid: null };
    recordSession(db, {
      id: 'demo',
      projectId: demo.projectId,
      cardIdHint: demo.cardId,
      ...sighting,
    });
    recordTourStandIn(db, 'demo');
    recordSession(db, {
      id: 'real',
      projectId: demo.projectId,
      cardIdHint: demo.cardId,
      ...sighting,
    });
    expect(isTourSession(db, 'demo')).toBe(true);
    expect(isTourSession(db, 'real')).toBe(false);
    expect(isTourSession(db, 'unknown')).toBe(false);
  });

  it('removes its card, stand-in sessions, space and project, and leaves the rest', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const demo = ensureTourDemo(db, folder);
    const kept = createCard(db, {
      projectId: ensureProject(db, tmpdir()).id,
      title: 'Real work',
      createdBy: 'user',
    });
    const sighting = { tmuxTarget: null, tmuxSocket: null, tmuxServerPid: null };
    recordSession(db, {
      id: 'demo',
      projectId: demo.projectId,
      cardIdHint: demo.cardId,
      ...sighting,
    });
    recordTourStandIn(db, 'demo');
    recordSession(db, {
      id: 'real',
      projectId: kept.projectId,
      cardIdHint: demo.cardId,
      ...sighting,
    });
    expect(getSession(db, 'demo').cardId).toBe(demo.cardId);
    expect(removeTourDemo(db)).toEqual(demo);
    expect(tourDemoOf(db)).toBeNull();
    expect(cardExists(db, demo.cardId)).toBe(false);
    expect(isTracked(db, 'demo')).toBe(false);
    expect(getSession(db, 'real').cardId).toBeNull();
    expect(listSpaces(db)).toEqual([]);
    expect(listProjects(db).map((project) => project.path)).toEqual([tmpdir()]);
    expect(cardExists(db, kept.id)).toBe(true);
  });

  it('leaves a space that took the id of its deleted space, and makes a new one', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const first = ensureTourDemo(db, folder);
    db.prepare('DELETE FROM space WHERE id = ?').run(first.spaceId);
    const work = createSpace(db, { name: 'Work', folders: [tmpdir()] });
    expect(work.id).toBe(first.spaceId);
    const second = ensureTourDemo(db, folder);
    expect(second.spaceId).not.toBe(work.id);
    expect(getSpace(db, second.spaceId)).toMatchObject({ name: 'Tour', folders: [folder] });
    removeTourDemo(db);
    expect(listSpaces(db).map((space) => space.name)).toEqual(['Work']);
  });

  it('leaves a card that took the id of its deleted card, and makes a new one', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const first = ensureTourDemo(db, folder);
    db.prepare('DELETE FROM card WHERE id = ?').run(first.cardId);
    const work = createCard(db, {
      projectId: ensureProject(db, tmpdir()).id,
      title: 'Real work',
      createdBy: 'user',
    });
    expect(work.id).toBe(first.cardId);
    expect(tourDemoOf(db)).toBeNull();
    const second = ensureTourDemo(db, folder);
    expect(second.cardId).not.toBe(work.id);
    expect(getCard(db, second.cardId).title).toBe(tourCardTitle);
    removeTourDemo(db);
    expect(getCard(db, work.id).title).toBe('Real work');
  });

  it('keeps its space when only the card was deleted', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const first = ensureTourDemo(db, folder);
    db.prepare('DELETE FROM card WHERE id = ?').run(first.cardId);
    const second = ensureTourDemo(db, folder);
    expect(second.spaceId).toBe(first.spaceId);
    expect(listSpaces(db).map((space) => space.name)).toEqual(['Tour']);
  });

  it('removes nothing when there is no demo', () => {
    expect(removeTourDemo(tempDatabase())).toBeNull();
  });

  it('titles its card for the tour', () => {
    const db = tempDatabase();
    const demo = ensureTourDemo(db, tourFolder());
    expect(db.prepare('SELECT title FROM card WHERE id = ?').get(demo.cardId)).toEqual({
      title: 'Try Tabline',
    });
  });

  it('keeps a demo card made under the title it had before the rename to Tabline', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const first = ensureTourDemo(db, folder);
    db.prepare('UPDATE card SET title = ? WHERE id = ?').run('Try the tracker', first.cardId);
    expect(tourDemoOf(db)).toEqual(first);
    expect(ensureTourDemo(db, folder).cardId).toBe(first.cardId);
    removeTourDemo(db);
    expect(cardExists(db, first.cardId)).toBe(false);
  });
});
