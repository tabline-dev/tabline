import { describe, expect, it } from 'vitest';
import { getCardView, listCardSummaries } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import { addNote } from '../src/notes.ts';
import { setPlanItemDone } from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import { recordSession } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

describe('getCardView', () => {
  it('gathers the card with its project, plan, notes and sessions', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A'],
    });
    addNote(db, card.id, 'user', 'Check Safari');
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: card.id,
    });
    const view = getCardView(db, card.id);
    expect(view.project.name).toBe('app');
    expect(view.items.map((item) => item.text)).toEqual(['A']);
    expect(view.notes.map((note) => note.body)).toEqual(['Check Safari']);
    expect(view.sessions.map((session) => session.id)).toEqual(['s1']);
  });
});

describe('listCardSummaries', () => {
  it('counts done items and filters by project', () => {
    const db = tempDatabase();
    const app = ensureProject(db, '/work/app');
    const site = ensureProject(db, '/work/site');
    const card = createCard(db, {
      projectId: app.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A', 'B'],
    });
    createCard(db, { projectId: site.id, title: 'Landing', createdBy: 'user' });
    setPlanItemDone(db, card.id, 1, true, 'user');
    expect(listCardSummaries(db, { projectId: app.id })).toEqual([
      {
        card: expect.objectContaining({ title: 'Fix login' }) as unknown,
        projectName: 'app',
        doneCount: 1,
        itemCount: 2,
        latestSession: null,
      },
    ]);
    expect(listCardSummaries(db)).toHaveLength(2);
  });

  it('puts the most recently updated card first', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const first = createCard(db, { projectId: project.id, title: 'First', createdBy: 'user' });
    createCard(db, { projectId: project.id, title: 'Second', createdBy: 'user' });
    db.prepare(
      "UPDATE card SET updated_at = '2000-01-01T00:00:00.000Z' WHERE title = 'Second'",
    ).run();
    expect(listCardSummaries(db).map((summary) => summary.card.id)).toEqual([
      first.id,
      first.id + 1,
    ]);
  });
});
