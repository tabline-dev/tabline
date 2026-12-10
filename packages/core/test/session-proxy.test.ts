import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createCard } from '../src/cards.ts';
import { SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  boardProxy,
  launchProxyOf,
  sessionProxyChoice,
  sessionsFollowingBoardProxy,
  setBoardProxy,
  setSessionProxyChoice,
} from '../src/session-proxy.ts';
import { recordSession, setSessionState } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const boardDefault = { url: 'http://proxy.lan:3128', noProxy: 'localhost,127.0.0.1' };
const custom = { url: 'https://ada:secret@other.lan:8443', noProxy: '' };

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

describe('the board default proxy', () => {
  it('has none until one is saved, and forgets it when cleared', () => {
    const db = withSession();
    expect(boardProxy(db)).toBeNull();
    setBoardProxy(db, boardDefault);
    expect(boardProxy(db)).toEqual(boardDefault);
    setBoardProxy(db, null);
    expect(boardProxy(db)).toBeNull();
  });
});

describe('the proxy choice of a session', () => {
  it('follows the board default until the session chooses otherwise', () => {
    const db = withSession();
    expect(sessionProxyChoice(db, sessionId)).toEqual({ kind: 'board-default' });
    setSessionProxyChoice(db, sessionId, { kind: 'off' });
    expect(sessionProxyChoice(db, sessionId)).toEqual({ kind: 'off' });
    setSessionProxyChoice(db, sessionId, { kind: 'custom', proxy: custom });
    expect(sessionProxyChoice(db, sessionId)).toEqual({ kind: 'custom', proxy: custom });
    setSessionProxyChoice(db, sessionId, { kind: 'board-default' });
    expect(sessionProxyChoice(db, sessionId)).toEqual({ kind: 'board-default' });
  });

  it('refuses a session it does not know', () => {
    const db = withSession();
    expect(() => sessionProxyChoice(db, 'missing')).toThrow(SessionNotFound);
    expect(() => {
      setSessionProxyChoice(db, 'missing', { kind: 'off' });
    }).toThrow(SessionNotFound);
  });
});

describe('the proxy a launch uses', () => {
  it('inherits the environment when neither the board nor the session sets a proxy', () => {
    const db = withSession();
    expect(launchProxyOf(db, sessionId)).toEqual({ kind: 'inherit' });
    expect(launchProxyOf(db, null)).toEqual({ kind: 'inherit' });
  });

  it('goes through the board default for a new session and a session that follows it', () => {
    const db = withSession();
    setBoardProxy(db, boardDefault);
    expect(launchProxyOf(db, null)).toEqual({ kind: 'through', proxy: boardDefault });
    expect(launchProxyOf(db, sessionId)).toEqual({ kind: 'through', proxy: boardDefault });
  });

  it('turns the proxy off or uses its own one when the session says so', () => {
    const db = withSession();
    setBoardProxy(db, boardDefault);
    setSessionProxyChoice(db, sessionId, { kind: 'off' });
    expect(launchProxyOf(db, sessionId)).toEqual({ kind: 'off' });
    setSessionProxyChoice(db, sessionId, { kind: 'custom', proxy: custom });
    expect(launchProxyOf(db, sessionId)).toEqual({ kind: 'through', proxy: custom });
  });

  it('uses the board default for a session the tracker has not seen yet', () => {
    const db = withSession();
    setBoardProxy(db, boardDefault);
    expect(launchProxyOf(db, '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d')).toEqual({
      kind: 'through',
      proxy: boardDefault,
    });
  });
});

describe('the sessions that follow the board default', () => {
  it('lists every session not ended that has no choice of its own, titled as the board titles it', () => {
    const db = withSession();
    const projectId = ensureProject(db, '/work/app').id;
    const card = createCard(db, { projectId, title: 'Fix login', createdBy: 'user' });
    const sighting = (id: string, cardIdHint: number | null, title: string | null) => {
      recordSession(db, {
        id,
        projectId,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint,
        title: title === null ? null : { text: title, kind: 'ai-title' },
      });
    };
    sighting('1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', card.id, 'Own title');
    sighting('2a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', null, 'Video site does not load');
    sighting('3a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', null, null);
    sighting('4a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', null, 'Off');
    setSessionProxyChoice(db, '4a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', { kind: 'off' });
    sighting('5a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', null, 'Ended');
    setSessionState(db, '5a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', 'ended');
    expect(
      [...sessionsFollowingBoardProxy(db)].sort((left, right) => left.id.localeCompare(right.id)),
    ).toEqual([
      { id: sessionId, title: 'New session' },
      { id: '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', title: 'Fix login' },
      { id: '2a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', title: 'Video site does not load' },
      { id: '3a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', title: 'New session' },
    ]);
  });
});
