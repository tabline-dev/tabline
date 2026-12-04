import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  defaultTelegramInstructions,
  effectiveTelegramInstructions,
  sessionTelegramInstructions,
  setDefaultTelegramInstructions,
  setSessionTelegramInstructions,
  setTelegramDeclined,
  telegramDeclined,
} from '../src/session-telegram.ts';
import { recordSession } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function withSession(): DatabaseSync {
  const db = tempDatabase();
  recordSession(db, {
    id: sessionId,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  return db;
}

describe('Telegram reply instructions', () => {
  it('has empty default instructions until they are saved', () => {
    const db = withSession();
    expect(defaultTelegramInstructions(db)).toBe('');
    setDefaultTelegramInstructions(db, 'Answer briefly.');
    expect(defaultTelegramInstructions(db)).toBe('Answer briefly.');
    setDefaultTelegramInstructions(db, 'Answer in Russian.');
    expect(defaultTelegramInstructions(db)).toBe('Answer in Russian.');
  });

  it('uses the default for a session without its own instructions', () => {
    const db = withSession();
    setDefaultTelegramInstructions(db, 'Answer briefly.');
    expect(sessionTelegramInstructions(db, sessionId)).toBeNull();
    expect(effectiveTelegramInstructions(db, sessionId)).toBe('Answer briefly.');
  });

  it('uses the instructions of the session over the default, even when empty', () => {
    const db = withSession();
    setDefaultTelegramInstructions(db, 'Answer briefly.');
    setSessionTelegramInstructions(db, sessionId, 'Send a summary only.');
    expect(effectiveTelegramInstructions(db, sessionId)).toBe('Send a summary only.');
    setSessionTelegramInstructions(db, sessionId, '');
    expect(effectiveTelegramInstructions(db, sessionId)).toBe('');
    setSessionTelegramInstructions(db, sessionId, null);
    expect(effectiveTelegramInstructions(db, sessionId)).toBe('Answer briefly.');
  });

  it('refuses instructions for a session it does not know', () => {
    const db = withSession();
    expect(() => {
      setSessionTelegramInstructions(db, 'missing', 'x');
    }).toThrow(SessionNotFound);
  });

  it('remembers that the user took the bot away from a session until it is connected again', () => {
    const db = withSession();
    expect(telegramDeclined(db, sessionId)).toBe(false);
    setTelegramDeclined(db, sessionId, true);
    expect(telegramDeclined(db, sessionId)).toBe(true);
    setTelegramDeclined(db, sessionId, false);
    expect(telegramDeclined(db, sessionId)).toBe(false);
  });
});
