import { describe, expect, it } from 'vitest';
import { createCard, getCard } from '../src/cards.ts';
import { SessionHasNoCard, SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  attachSessionToCard,
  cardOfSession,
  endSessionsMissingFrom,
  getSession,
  recordSession,
  recordStop,
  type SessionSighting,
  sessionsOfCard,
  setSessionState,
  tmuxSocketsInUse,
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
    tmuxSocket: null,
    tmuxServerPid: null,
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

  it('forgets the tmux pane, socket and server when a later sighting is outside tmux', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3', tmuxSocket: socketA, tmuxServerPid: 100 }));
    expect(recordSession(db, sighting())).toMatchObject({
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
    });
  });

  it('does not end again a session resumed outside tmux after it ended', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3', tmuxSocket: socketA, tmuxServerPid: 100 }));
    setSessionState(db, 's1', 'ended');
    recordSession(db, sighting());
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('takes pane, socket and server from the latest sighting together', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3', tmuxSocket: socketA, tmuxServerPid: 100 }));
    expect(
      recordSession(db, sighting({ tmuxTarget: '%7', tmuxSocket: socketB, tmuxServerPid: 200 })),
    ).toMatchObject({ tmuxTarget: '%7', tmuxSocket: socketB, tmuxServerPid: 200 });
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

const socketA = '/tmp/tmux-1000/a';
const socketB = '/tmp/tmux-1000/b';

describe('endSessionsMissingFrom', () => {
  it('ends a session recorded under another server pid although its pane id is live', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%0', tmuxSocket: socketA, tmuxServerPid: 100 }));
    expect(endSessionsMissingFrom(db, socketA, 200, new Set(['%0']))).toBe(1);
    expect(getSession(db, 's1').state).toBe('ended');
  });

  it('keeps a session recorded without a server pid whose pane id is live', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%0', tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 200, new Set(['%0']))).toBe(0);
  });

  it('ends a session whose target is not live on its socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1', tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set(['%2']))).toBe(1);
    expect(getSession(db, 's1').state).toBe('ended');
  });

  it('keeps a session whose target is live', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%2', tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set(['%2']))).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('keeps a session that has no target', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('keeps a session recorded without a socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1' }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('keeps a session that runs under another socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1', tmuxSocket: socketB }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('does not count a session that already ended', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1', tmuxSocket: socketA }));
    setSessionState(db, 's1', 'ended');
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
  });

  it('counts only the sessions that changed', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'gone', tmuxTarget: '%1', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'alive', tmuxTarget: '%2', tmuxSocket: socketA }));
    recordSession(
      db,
      sighting({ id: 'also-gone', tmuxTarget: 'trk-0a1b2c3d', tmuxSocket: socketA }),
    );
    expect(endSessionsMissingFrom(db, socketA, 100, new Set(['%2']))).toBe(2);
  });
});

describe('tmuxSocketsInUse', () => {
  it('lists each socket of the live sessions with a target once', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'a1', tmuxTarget: '%1', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'a2', tmuxTarget: '%2', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'b1', tmuxTarget: '%1', tmuxSocket: socketB }));
    expect(tmuxSocketsInUse(db)).toEqual([socketA, socketB]);
  });

  it('leaves out ended sessions, sessions without a target and sessions without a socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'ended', tmuxTarget: '%1', tmuxSocket: socketA }));
    setSessionState(db, 'ended', 'ended');
    recordSession(db, sighting({ id: 'no-target', tmuxSocket: socketB }));
    recordSession(db, sighting({ id: 'no-socket', tmuxTarget: '%3' }));
    expect(tmuxSocketsInUse(db)).toEqual([]);
  });
});
