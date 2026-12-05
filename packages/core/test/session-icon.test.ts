import { describe, expect, it } from 'vitest';
import { InvalidSessionIcon, SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import { getSession, recordSession, setSessionIcon } from '../src/sessions.ts';
import { isSessionIcon, sessionIconLengthLimit } from '../src/types.ts';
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
  it.each(['🚀', '🛠️', '👩‍💻', '👍🏽', '🇫🇷', '❤️'])('accepts the single emoji %s', (icon) => {
    expect(isSessionIcon(icon)).toBe(true);
  });

  it.each([
    ['an empty text', ''],
    ['a letter', 'a'],
    ['a digit', '7'],
    ['two emoji', '🚀🧪'],
    ['an emoji with a letter', '🚀a'],
    ['an emoji with spaces around it', ' 🚀 '],
    ['punctuation', '#'],
  ])('refuses %s', (_name, icon) => {
    expect(isSessionIcon(icon)).toBe(false);
  });

  it(`refuses a text longer than ${String(sessionIconLengthLimit)} UTF-16 units even if it is one grapheme`, () => {
    const longFamily = '👩‍👩‍👧‍👦🏽🏽🏽';
    expect(longFamily.length).toBeGreaterThan(sessionIconLengthLimit);
    expect(isSessionIcon(longFamily)).toBe(false);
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
