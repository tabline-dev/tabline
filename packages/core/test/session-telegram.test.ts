import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  defaultTelegramInstructions,
  effectiveTelegramInstructions,
  recordTelegramInstructionsAtStart,
  sessionTelegramInstructions,
  setDefaultTelegramInstructions,
  setSessionTelegramInstructions,
  setTelegramBotsEnabled,
  setTelegramDeclined,
  telegramBotsEnabled,
  telegramDeclined,
  telegramInstructionsChangedSinceStart,
  telegramInstructionsForContext,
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

describe('the switch for Telegram bots', () => {
  it('is on until it is switched off, and back on again', () => {
    const db = tempDatabase();
    expect(telegramBotsEnabled(db)).toBe(true);
    setTelegramBotsEnabled(db, false);
    expect(telegramBotsEnabled(db)).toBe(false);
    setTelegramBotsEnabled(db, true);
    expect(telegramBotsEnabled(db)).toBe(true);
  });
});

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
  it('gives the context the effective instructions trimmed and cut to 2000 characters', () => {
    const db = withSession();
    setSessionTelegramInstructions(db, sessionId, `  ${'a'.repeat(2100)}  `);
    expect(telegramInstructionsForContext(db, sessionId)).toBe('a'.repeat(2000));
  });

  it('tells whether the instructions changed since the session started with them', () => {
    const db = withSession();
    setDefaultTelegramInstructions(db, 'Answer briefly.');
    expect(telegramInstructionsChangedSinceStart(db, sessionId)).toBe(true);
    recordTelegramInstructionsAtStart(db, sessionId, 'Answer briefly.');
    expect(telegramInstructionsChangedSinceStart(db, sessionId)).toBe(false);
    setSessionTelegramInstructions(db, sessionId, ' Answer briefly. ');
    expect(telegramInstructionsChangedSinceStart(db, sessionId)).toBe(false);
    setSessionTelegramInstructions(db, sessionId, 'Report only when done.');
    expect(telegramInstructionsChangedSinceStart(db, sessionId)).toBe(true);
    setSessionTelegramInstructions(db, sessionId, null);
    expect(telegramInstructionsChangedSinceStart(db, sessionId)).toBe(false);
  });
});
