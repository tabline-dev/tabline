import { describe, expect, it } from 'vitest';
import { createCard, getCard } from '../src/cards.ts';
import { SessionHasNoCard, SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  attachSessionToCard,
  cardOfSession,
  recordSession,
  recordStop,
  type SessionSighting,
  sessionsOfCard,
  setSessionState,
} from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

function setup() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
  const sighting = (overrides: Partial<SessionSighting> = {}): SessionSighting => ({
    id: 's1',
    projectId: project.id,
    tmuxTarget: null,
    cardIdHint: null,
    ...overrides,
  });
  return { db, card, sighting };
}

describe('recordSession', () => {
  it('records a new session as idle and without a card', () => {
    const { db, sighting } = setup();
    expect(recordSession(db, sighting())).toMatchObject({ id: 's1', state: 'idle', cardId: null });
  });

  it('attaches a new session to the hinted card and starts the card', () => {
    const { db, card, sighting } = setup();
    expect(recordSession(db, sighting({ cardIdHint: card.id })).cardId).toBe(card.id);
    expect(getCard(db, card.id).status).toBe('in_progress');
  });

  it('ignores a hint that points at a missing card', () => {
    const { db, sighting } = setup();
    expect(recordSession(db, sighting({ cardIdHint: 404 })).cardId).toBeNull();
  });

  it('keeps the existing card when the same session is seen again with another hint', () => {
    const { db, card, sighting } = setup();
    const other = createCard(db, { projectId: card.projectId, title: 'Other', createdBy: 'user' });
    recordSession(db, sighting({ cardIdHint: card.id }));
    expect(recordSession(db, sighting({ cardIdHint: other.id })).cardId).toBe(card.id);
  });

  it('attaches a known session without a card to a later hint', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting());
    expect(recordSession(db, sighting({ cardIdHint: card.id })).cardId).toBe(card.id);
  });

  it('revives an ended session as idle when it is seen again', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'ended');
    expect(recordSession(db, sighting()).state).toBe('idle');
  });

  it('keeps the known tmux target when a later sighting has none', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3' }));
    expect(recordSession(db, sighting()).tmuxTarget).toBe('%3');
  });
});

describe('session state', () => {
  it('stores the last message and waits for the user on stop', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'working');
    expect(recordStop(db, 's1', 'All tests pass')).toMatchObject({
      state: 'waiting_for_you',
      lastMessage: 'All tests pass',
    });
  });

  it('keeps the previous last message when a stop has none', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', 'All tests pass');
    expect(recordStop(db, 's1', null).lastMessage).toBe('All tests pass');
  });

  it('throws SessionNotFound for an unknown session', () => {
    expect(() => setSessionState(tempDatabase(), 'ghost', 'working')).toThrow(SessionNotFound);
  });
});

describe('session and card', () => {
  it('throws SessionHasNoCard when the session has no card', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    expect(() => cardOfSession(db, 's1')).toThrow(SessionHasNoCard);
  });

  it('returns the card a session was attached to', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting());
    attachSessionToCard(db, 's1', card.id);
    expect(cardOfSession(db, 's1').id).toBe(card.id);
  });

  it('lists the newest session of a card first', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting({ id: 'older', cardIdHint: card.id }));
    recordSession(db, sighting({ id: 'newer', cardIdHint: card.id }));
    expect(sessionsOfCard(db, card.id).map((session) => session.id)).toEqual(['newer', 'older']);
  });
});
