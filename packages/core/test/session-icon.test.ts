import { describe, expect, it } from 'vitest';
import { createCard } from '../src/cards.ts';
import { InvalidSessionIcon, SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  attachSessionToCard,
  getSession,
  recordSession,
  setSessionIcon,
  setSessionState,
} from '../src/sessions.ts';
import {
  isSessionIcon,
  isSessionImageIcon,
  sessionIconLengthLimit,
  sessionImageIconHash,
  sessionImageIconOf,
} from '../src/types.ts';
import { tempDatabase } from './temp-database.ts';

function sessionInFreshDatabase() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  recordSession(db, {
    id: 's1',
    projectId: project.id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  return db;
}

describe('isSessionIcon', () => {
  it.each(['🚀', '🛠️', '👩‍💻', '👍🏽', '🇫🇷', '❤️', '#️⃣', '1️⃣'])(
    'accepts the single emoji %s',
    (icon) => {
      expect(isSessionIcon(icon)).toBe(true);
    },
  );

  it.each([
    ['an empty text', ''],
    ['a letter', 'a'],
    ['a digit', '7'],
    ['two emoji', '🚀🧪'],
    ['an emoji with a letter', '🚀a'],
    ['an emoji with spaces around it', ' 🚀 '],
    ['punctuation', '#'],
    ['the copyright sign', '©'],
    ['the trade mark sign', '™'],
    ['a double exclamation mark without emoji presentation', '‼'],
    ['a letter with the emoji presentation selector', 'a\uFE0F'],
  ])('refuses %s', (_name, icon) => {
    expect(isSessionIcon(icon)).toBe(false);
  });

  it(`refuses a text longer than ${String(sessionIconLengthLimit)} UTF-16 units even if it is one grapheme`, () => {
    const longFamily = '👩‍👩‍👧‍👦🏽🏽🏽';
    expect(longFamily.length).toBeGreaterThan(sessionIconLengthLimit);
    expect(isSessionIcon(longFamily)).toBe(false);
  });
});

const photoHash = 'a'.repeat(64);

describe('session photo icons', () => {
  it('names an uploaded photo by the SHA-256 of its content', () => {
    expect(sessionImageIconOf(photoHash)).toBe(`image:${photoHash}`);
    expect(isSessionImageIcon(`image:${photoHash}`)).toBe(true);
    expect(sessionImageIconHash(`image:${photoHash}`)).toBe(photoHash);
  });

  it('accepts a photo icon as a session icon', () => {
    expect(isSessionIcon(`image:${photoHash}`)).toBe(true);
  });

  it.each([
    ['a hash in upper case', `image:${'A'.repeat(64)}`],
    ['a hash that is too short', `image:${'a'.repeat(63)}`],
    ['a hash that is too long', `image:${'a'.repeat(65)}`],
    ['a hash with a letter outside hex', `image:${'g'.repeat(64)}`],
    ['a path in place of the hash', 'image:../../etc/passwd'],
    ['an emoji', '🚀'],
  ])('does not take %s for a photo icon', (_name, icon) => {
    expect(isSessionImageIcon(icon)).toBe(false);
    expect(sessionImageIconHash(icon)).toBeNull();
  });

  it('keeps a photo icon on the session and passes it to the next session of the card', () => {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    const start = (id: string) =>
      recordSession(db, {
        id,
        projectId: project.id,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint: card.id,
      });
    start('s1');
    expect(setSessionIcon(db, 's1', `image:${photoHash}`).icon).toBe(`image:${photoHash}`);
    setSessionState(db, 's1', 'ended');
    expect(start('s2').icon).toBe(`image:${photoHash}`);
  });

  it('refuses a malformed photo icon', () => {
    expect(() => setSessionIcon(sessionInFreshDatabase(), 's1', 'image:abc')).toThrow(
      InvalidSessionIcon,
    );
  });
});

describe('setSessionIcon', () => {
  it('starts every session without an icon', () => {
    expect(getSession(sessionInFreshDatabase(), 's1').icon).toBeNull();
  });

  it('keeps the chosen emoji on the session', () => {
    const db = sessionInFreshDatabase();
    expect(setSessionIcon(db, 's1', '🧪').icon).toBe('🧪');
    expect(getSession(db, 's1').icon).toBe('🧪');
  });

  it('removes the icon when given none', () => {
    const db = sessionInFreshDatabase();
    setSessionIcon(db, 's1', '🧪');
    expect(setSessionIcon(db, 's1', null).icon).toBeNull();
  });

  it('refuses anything but a single emoji and keeps the icon it had', () => {
    const db = sessionInFreshDatabase();
    setSessionIcon(db, 's1', '🧪');
    expect(() => setSessionIcon(db, 's1', 'ab')).toThrow(InvalidSessionIcon);
    expect(getSession(db, 's1').icon).toBe('🧪');
  });

  it('refuses a session that does not exist', () => {
    expect(() => setSessionIcon(sessionInFreshDatabase(), 'missing', '🧪')).toThrow(
      SessionNotFound,
    );
  });
});

describe('the icon of a card that moves to a new session', () => {
  function cardWithEndedSession(icon: string | null) {
    const db = tempDatabase();
    const project = ensureProject(db, '/work/app');
    const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    recordSession(db, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: card.id,
    });
    setSessionIcon(db, 's1', icon);
    setSessionState(db, 's1', 'ended');
    const startNext = (id: string, cardIdHint: number | null = card.id) =>
      recordSession(db, {
        id,
        projectId: project.id,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint,
      });
    return { db, card, startNext };
  }

  it('gives a session that joins the card the icon of its newest earlier session', () => {
    const { startNext } = cardWithEndedSession('🧪');
    expect(startNext('s2').icon).toBe('🧪');
  });

  it('takes the icon of the newest earlier session when several worked on the card', () => {
    const { db, startNext } = cardWithEndedSession('🧪');
    startNext('s2');
    setSessionIcon(db, 's2', '🦄');
    expect(startNext('s3').icon).toBe('🦄');
  });

  it('keeps the icon a joining session already has', () => {
    const { db, card, startNext } = cardWithEndedSession('🧪');
    startNext('s2', null);
    setSessionIcon(db, 's2', '🦄');
    expect(attachSessionToCard(db, 's2', card.id).icon).toBe('🦄');
  });

  it('leaves a joining session without an icon when the card never had one', () => {
    const { startNext } = cardWithEndedSession(null);
    expect(startNext('s2').icon).toBeNull();
  });

  it('keeps a removed icon removed when the session is attached to its card again', () => {
    const { db, card, startNext } = cardWithEndedSession('🧪');
    startNext('s2');
    setSessionIcon(db, 's2', null);
    expect(attachSessionToCard(db, 's2', card.id).icon).toBeNull();
  });
});
