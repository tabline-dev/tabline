import { describe, expect, it } from 'vitest';
import { createCard, getCard } from '../src/cards.ts';
import { CardNotFound, SessionNotFound } from '../src/errors.ts';
import { ensureProject, listProjects } from '../src/projects.ts';
import {
  adoptMachineSession,
  getSession,
  listLiveSessions,
  listTrackedSessions,
  recordSession,
  setSessionState,
  undoMachineAdoption,
} from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

const historicId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

describe('adoptMachineSession', () => {
  it('adds the project, records the session as ended and binds it to a new in-progress card', () => {
    const db = tempDatabase();
    const { view } = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/work/app',
      cwd: '/work/app/web',
      title: { text: 'Fix the login form', kind: 'ai-title' },
      fallbackTitle: 'unused',
    });
    expect(view.project).toMatchObject({ path: '/work/app', name: 'app' });
    expect(view.card).toMatchObject({ title: 'Fix the login form', status: 'in_progress' });
    expect(getSession(db, historicId)).toMatchObject({
      cardId: view.card.id,
      cwd: '/work/app/web',
      state: 'ended',
      title: 'Fix the login form',
      titleKind: 'ai-title',
    });
    expect(listLiveSessions(db)).toEqual([]);
  });

  it('uses a known project and titles the card from the first prompt, cut to 60 characters', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const { view } = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/work/app',
      cwd: '/work/app/web',
      title: null,
      fallbackTitle: `Please ${'x'.repeat(80)}`,
    });
    expect(listProjects(db)).toHaveLength(1);
    expect(view.card.projectId).toBe(project.id);
    expect(Array.from(view.card.title)).toHaveLength(60);
    expect(getSession(db, historicId)).toMatchObject({ title: null, titleKind: null });
  });

  it('returns the card a tracked session already has instead of making another', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Kept', createdBy: 'user' });
    recordSession(db, {
      id: historicId,
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: card.id,
    });
    setSessionState(db, historicId, 'ended');
    const { view } = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/elsewhere',
      cwd: '/elsewhere',
      title: null,
      fallbackTitle: 'Other',
    });
    expect(view.card.id).toBe(card.id);
    expect(listProjects(db)).toHaveLength(1);
  });

  it('gives a tracked session without a card a card in its own project', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: historicId,
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const { view } = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/elsewhere',
      cwd: '/elsewhere',
      title: { text: 'Renamed', kind: 'custom-title' },
      fallbackTitle: 'Other',
    });
    expect(view.card).toMatchObject({ projectId: project.id, title: 'Renamed' });
    expect(getSession(db, historicId).cardId).toBe(view.card.id);
  });
});

describe('undoMachineAdoption', () => {
  it('removes the card, the session and the project an adoption made', () => {
    const db = tempDatabase();
    const adoption = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/work/app',
      cwd: '/work/app',
      title: null,
      fallbackTitle: 'Doomed',
    });
    undoMachineAdoption(db, adoption.made);
    expect(() => getCard(db, adoption.view.card.id)).toThrow(CardNotFound);
    expect(() => getSession(db, historicId)).toThrow(SessionNotFound);
    expect(listProjects(db)).toEqual([]);
  });

  it('keeps the project and session that existed before, removing only the new card', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: historicId,
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const adoption = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/work/app',
      cwd: '/work/app',
      title: null,
      fallbackTitle: 'Doomed',
    });
    undoMachineAdoption(db, adoption.made);
    expect(() => getCard(db, adoption.view.card.id)).toThrow(CardNotFound);
    expect(getSession(db, historicId).cardId).toBeNull();
    expect(listProjects(db)).toHaveLength(1);
  });

  it('changes nothing when the session already had its card', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Kept', createdBy: 'user' });
    recordSession(db, {
      id: historicId,
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: card.id,
    });
    const adoption = adoptMachineSession(db, {
      sessionId: historicId,
      projectPath: '/work/app',
      cwd: '/work/app',
      title: null,
      fallbackTitle: 'Other',
    });
    undoMachineAdoption(db, adoption.made);
    expect(getSession(db, historicId).cardId).toBe(card.id);
  });
});

describe('listTrackedSessions', () => {
  it('lists every tracked session with its state and card title', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Kept', createdBy: 'user' });
    const sight = (id: string, cardIdHint: number | null) =>
      recordSession(db, {
        id,
        projectId: project.id,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint,
      });
    sight('live', null);
    sight('done', card.id);
    setSessionState(db, 'done', 'ended');
    expect(listTrackedSessions(db)).toEqual([
      { id: 'done', state: 'ended', cardId: card.id, cardTitle: 'Kept' },
      { id: 'live', state: 'idle', cardId: null, cardTitle: null },
    ]);
  });
});
