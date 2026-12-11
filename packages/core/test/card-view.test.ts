import { describe, expect, it } from 'vitest';
import { getCardView, listCardSummaries } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import { addNote, deleteNote } from '../src/notes.ts';
import {
  deletePlanItem,
  listPlanItems,
  setPlanItemDone,
  setStepStatus,
  startPlanItem,
} from '../src/plan.ts';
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
        latestDoneSteps: [expect.objectContaining({ text: 'A' }) as unknown],
        nextSteps: [expect.objectContaining({ text: 'B' }) as unknown],
        openStepCount: 1,
        pausedStepCount: 0,
        lastNote: null,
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

  it('gives as next steps the open steps in plan order, or none when all are done', () => {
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
    expect(listCardSummaries(db)[0]?.nextSteps.map((step) => step.text)).toEqual(['B']);
    setPlanItemDone(db, card.id, 2, true, 'user');
    expect(listCardSummaries(db)[0]?.nextSteps).toEqual([]);
  });

  it('counts open steps of the working list only, keeping paused ones apart', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A', 'B', 'C', 'D', 'E'],
    });
    setPlanItemDone(db, card.id, 1, true, 'user');
    const [, second, third] = listPlanItems(db, card.id);
    setStepStatus(db, card.id, second?.id ?? 0, 'paused', 'user');
    setStepStatus(db, card.id, third?.id ?? 0, 'paused', 'user');
    expect(listCardSummaries(db)[0]).toMatchObject({ openStepCount: 2, pausedStepCount: 2 });
  });

  it('puts the started open step before the others, saying it is started', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A', 'B', 'C'],
    });
    expect(listCardSummaries(db)[0]?.nextSteps[0]).toEqual(
      expect.objectContaining({ text: 'A', status: 'waiting' }),
    );
    startPlanItem(db, card.id, 3);
    expect(listCardSummaries(db)[0]?.nextSteps).toEqual([
      expect.objectContaining({ text: 'C', status: 'in-progress' }),
      expect.objectContaining({ text: 'A', status: 'waiting' }),
      expect.objectContaining({ text: 'B', status: 'waiting' }),
    ]);
    setPlanItemDone(db, card.id, 3, true, 'user');
    expect(listCardSummaries(db)[0]?.nextSteps[0]).toEqual(
      expect.objectContaining({ text: 'A', status: 'waiting' }),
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
    expect(byTitle.get('First')?.nextSteps.map((step) => step.text)).toEqual(['A2']);
    expect(byTitle.get('Second')?.recentDoneSteps.map((step) => step.text)).toEqual(['B2']);
    expect(byTitle.get('Second')?.nextSteps.map((step) => step.text)).toEqual(['B1']);
  });

  it('gives at most three next steps', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    createCard(db, {
      projectId: project.id,
      title: 'Long plan',
      createdBy: 'user',
      items: ['A', 'B', 'C', 'D', 'E'],
    });
    expect(listCardSummaries(db)[0]?.nextSteps.map((step) => step.text)).toEqual(['A', 'B', 'C']);
  });

  it('gives the three steps done last, newest first, however long ago', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['A', 'B', 'C', 'D', 'Deleted'],
    });
    for (const position of [1, 2, 3, 4, 5]) setPlanItemDone(db, card.id, position, true, 'user');
    const doneDaysAgo = { A: 40, B: 30, C: 20, D: 10, Deleted: 1 };
    for (const [text, days] of Object.entries(doneDaysAgo)) {
      db.prepare(
        "UPDATE plan_item SET done_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?) WHERE text = ?",
      ).run(`-${String(days)} days`, text);
    }
    const deleted = listPlanItems(db, card.id).find((item) => item.text === 'Deleted');
    deletePlanItem(db, card.id, deleted?.id ?? 0);
    expect(listCardSummaries(db)[0]?.latestDoneSteps.map((step) => step.text)).toEqual([
      'D',
      'C',
      'B',
    ]);
  });

  it('gives the newest note that is not deleted, with its time', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Notes', createdBy: 'user' });
    expect(listCardSummaries(db)[0]?.lastNote).toBeNull();
    addNote(db, card.id, 'user', 'First thought');
    const second = addNote(db, card.id, 'claude', 'Second thought');
    expect(listCardSummaries(db)[0]?.lastNote).toEqual({
      body: 'Second thought',
      createdAt: second.createdAt,
    });
    deleteNote(db, card.id, second.id);
    expect(listCardSummaries(db)[0]?.lastNote?.body).toBe('First thought');
  });
});
