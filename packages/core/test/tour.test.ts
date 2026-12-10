import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { cardExists, createCard } from '../src/cards.ts';
import { listNotes } from '../src/notes.ts';
import { listPlanItems } from '../src/plan.ts';
import { ensureProject, listProjects } from '../src/projects.ts';
import { getSession, isTracked, recordSession } from '../src/sessions.ts';
import { createSpace, getSpace, listSpaces } from '../src/spaces.ts';
import {
  ensureTourDemo,
  isTourSession,
  removeTourDemo,
  setWelcomeDismissed,
  tourCardTitle,
  tourDemoOf,
  welcomeDismissed,
} from '../src/tour.ts';
import { tempDatabase } from './temp-database.ts';

function tourFolder(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'trk-tour-')));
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
    expect(getSpace(db, ensureTourDemo(db, folder).spaceId).name).toBe('Tracker tour');
  });

  it('knows the sessions of its card and no others', () => {
    const db = tempDatabase();
    const demo = ensureTourDemo(db, tourFolder());
    const other = createCard(db, {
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
    recordSession(db, {
      id: 'real',
      projectId: other.projectId,
      cardIdHint: other.id,
      ...sighting,
    });
    expect(isTourSession(db, 'demo')).toBe(true);
    expect(isTourSession(db, 'real')).toBe(false);
    expect(isTourSession(db, 'unknown')).toBe(false);
  });

  it('removes its card, sessions, space and project, and leaves the rest', () => {
    const db = tempDatabase();
    const folder = tourFolder();
    const demo = ensureTourDemo(db, folder);
    const kept = createCard(db, {
      projectId: ensureProject(db, tmpdir()).id,
      title: 'Real work',
      createdBy: 'user',
    });
    recordSession(db, {
      id: 'demo',
      projectId: demo.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: demo.cardId,
    });
    expect(getSession(db, 'demo').cardId).toBe(demo.cardId);
    expect(removeTourDemo(db)).toEqual(demo);
    expect(tourDemoOf(db)).toBeNull();
    expect(cardExists(db, demo.cardId)).toBe(false);
    expect(isTracked(db, 'demo')).toBe(false);
    expect(listSpaces(db)).toEqual([]);
    expect(listProjects(db).map((project) => project.path)).toEqual([tmpdir()]);
    expect(cardExists(db, kept.id)).toBe(true);
  });

  it('removes nothing when there is no demo', () => {
    expect(removeTourDemo(tempDatabase())).toBeNull();
  });

  it('titles its card for the tour', () => {
    const db = tempDatabase();
    const demo = ensureTourDemo(db, tourFolder());
    expect(db.prepare('SELECT title FROM card WHERE id = ?').get(demo.cardId)).toEqual({
      title: tourCardTitle,
    });
  });
});
