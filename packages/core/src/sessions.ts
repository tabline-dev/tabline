import type { DatabaseSync } from 'node:sqlite';
import { cardExists, getCard, setCardStatus } from './cards.ts';
import * as column from './columns.ts';
import { SessionHasNoCard, SessionNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import { type Card, type Session, type SessionState, sessionStates } from './types.ts';

export interface SessionSighting {
  readonly id: string;
  readonly projectId: number;
  readonly tmuxTarget: string | null;
  readonly cardIdHint: number | null;
}

export function recordSession(db: DatabaseSync, sighting: SessionSighting): Session {
  return inTransaction(db, () => {
    db.prepare(
      `INSERT INTO session (id, project_id, tmux_target) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         last_activity_at = ${nowSql},
         tmux_target = coalesce(excluded.tmux_target, session.tmux_target),
         state = CASE WHEN session.state = 'ended' THEN 'idle' ELSE session.state END`,
    ).run(sighting.id, sighting.projectId, sighting.tmuxTarget);
    const session = getSession(db, sighting.id);
    const hint = sighting.cardIdHint;
    if (session.cardId === null && hint !== null && cardExists(db, hint)) {
      return attachSessionToCard(db, session.id, hint);
    }
    return session;
  });
}

export function getSession(db: DatabaseSync, sessionId: string): Session {
  const row = db.prepare('SELECT * FROM session WHERE id = ?').get(sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function setSessionState(db: DatabaseSync, sessionId: string, state: SessionState): Session {
  const row = db
    .prepare(`UPDATE session SET state = ?, last_activity_at = ${nowSql} WHERE id = ? RETURNING *`)
    .get(state, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function recordStop(
  db: DatabaseSync,
  sessionId: string,
  lastMessage: string | null,
): Session {
  const row = db
    .prepare(
      `UPDATE session SET state = 'waiting_for_you', last_message = coalesce(?, last_message), last_activity_at = ${nowSql} WHERE id = ? RETURNING *`,
    )
    .get(lastMessage, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function attachSessionToCard(db: DatabaseSync, sessionId: string, cardId: number): Session {
  return inTransaction(db, () => {
    setCardStatus(db, cardId, 'in_progress');
    const row = db
      .prepare('UPDATE session SET card_id = ? WHERE id = ? RETURNING *')
      .get(cardId, sessionId);
    return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
  });
}

export function sessionsOfCard(db: DatabaseSync, cardId: number): Session[] {
  return db
    .prepare('SELECT * FROM session WHERE card_id = ? ORDER BY started_at DESC, rowid DESC')
    .all(cardId)
    .map(toSession);
}

export function cardOfSession(db: DatabaseSync, sessionId: string): Card {
  const session = getSession(db, sessionId);
  if (session.cardId === null) throw new SessionHasNoCard(sessionId);
  return getCard(db, session.cardId);
}

function toSession(row: column.Row): Session {
  return {
    id: column.text(row, 'id'),
    projectId: column.integer(row, 'project_id'),
    cardId: column.nullableInteger(row, 'card_id'),
    tmuxTarget: column.nullableText(row, 'tmux_target'),
    state: column.oneOf(row, 'state', sessionStates),
    startedAt: column.text(row, 'started_at'),
    lastActivityAt: column.text(row, 'last_activity_at'),
    lastMessage: column.nullableText(row, 'last_message'),
  };
}
