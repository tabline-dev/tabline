import { describe, expect, it } from 'vitest';
import { getCardView, listCardSummaries } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import { addNote } from '../src/notes.ts';
import { deletePlanItem, listPlanItems, setPlanItemDone, startPlanItem } from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import { recordSession, setSessionState } from '../src/sessions.ts';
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
        currentSession: null,
        recentDoneSteps: [expect.objectContaining({ text: 'A' }) as unknown],
        nextStep: expect.objectContaining({ text: 'B' }) as unknown,
      },
    ]);
    expect(listCardSummaries(db)).toHaveLength(2);
  });

  it('gives as current session the newest one not ended, even when a newer one has ended', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    for (const id of ['live-older', 'ended-newer']) {
      recordSession(db, {
        id,
        projectId: project.id,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint: card.id,
      });
    }
    db.prepare(
      "UPDATE session SET started_at = '2026-12-01T10:00:00.000Z' WHERE id = 'live-older'",
    ).run();
    db.prepare(
      "UPDATE session SET started_at = '2026-12-01T10:05:00.000Z' WHERE id = 'ended-newer'",
    ).run();
    setSessionState(db, 'ended-newer', 'ended');
    const [summary] = listCardSummaries(db);
    expect(summary?.latestSession?.id).toBe('ended-newer');
    expect(summary?.currentSession?.id).toBe('live-older');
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

  it('gives the steps done in the last eight days in plan order with when each was done', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Old', 'Recent', 'Deleted', 'Open'],
    });
    for (const position of [1, 2, 3]) setPlanItemDone(db, card.id, position, true, 'user');
    db.prepare(
      "UPDATE plan_item SET done_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-9 days') WHERE text = 'Old'",
    ).run();
    const deleted = listPlanItems(db, card.id).find((item) => item.text === 'Deleted');
    deletePlanItem(db, card.id, deleted?.id ?? 0);
    const [summary] = listCardSummaries(db);
    expect(summary?.recentDoneSteps.map((step) => step.text)).toEqual(['Recent']);
    expect(summary?.recentDoneSteps[0]?.doneAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('gives as next step the first open step in plan order, or none when all are done', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A', 'B', 'C'],
    });
    setPlanItemDone(db, card.id, 1, true, 'user');
    setPlanItemDone(db, card.id, 3, true, 'user');
    expect(listCardSummaries(db)[0]?.nextStep?.text).toBe('B');
    setPlanItemDone(db, card.id, 2, true, 'user');
    expect(listCardSummaries(db)[0]?.nextStep).toBeNull();
  });

  it('gives as next step the started open step before the first open one, saying it is started', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A', 'B', 'C'],
    });
    expect(listCardSummaries(db)[0]?.nextStep).toEqual(
      expect.objectContaining({ text: 'A', started: false }),
    );
    startPlanItem(db, card.id, 3);
    expect(listCardSummaries(db)[0]?.nextStep).toEqual(
      expect.objectContaining({ text: 'C', started: true }),
    );
    setPlanItemDone(db, card.id, 3, true, 'user');
    expect(listCardSummaries(db)[0]?.nextStep).toEqual(
      expect.objectContaining({ text: 'A', started: false }),
    );
  });

  it("keeps each card's done and next steps to that card", () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const first = createCard(db, {
      projectId: project.id,
      title: 'First',
      createdBy: 'user',
      items: ['A1', 'A2'],
    });
    const second = createCard(db, {
      projectId: project.id,
      title: 'Second',
      createdBy: 'user',
      items: ['B1', 'B2'],
    });
    setPlanItemDone(db, first.id, 1, true, 'user');
    setPlanItemDone(db, second.id, 2, true, 'user');
    const byTitle = new Map(listCardSummaries(db).map((summary) => [summary.card.title, summary]));
    expect(byTitle.get('First')?.recentDoneSteps.map((step) => step.text)).toEqual(['A1']);
    expect(byTitle.get('First')?.nextStep?.text).toBe('A2');
    expect(byTitle.get('Second')?.recentDoneSteps.map((step) => step.text)).toEqual(['B2']);
    expect(byTitle.get('Second')?.nextStep?.text).toBe('B1');
  });
});
