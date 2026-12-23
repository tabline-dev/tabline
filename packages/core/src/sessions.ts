import type { DatabaseSync } from 'node:sqlite';
import { getCardView } from './card-view.ts';
import { cardExists, createCard, getCard, setCardStatus } from './cards.ts';
import * as column from './columns.ts';
import { recordSessionOfDeviceCard } from './device-permissions.ts';
import {
  InvalidSessionIcon,
  SessionAlreadyHasCard,
  SessionHasNoCard,
  SessionNotFound,
} from './errors.ts';
import { ensureProject, findProjectByPath, getProject } from './projects.ts';
import { spaceMembershipSql } from './spaces.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import {
  type Card,
  type CardView,
  isSessionIcon,
  type PauseReason,
  pauseReasons,
  type Session,
  type SessionState,
  type SessionSummary,
  type SessionTitle,
  sessionStates,
  sessionTitleKinds,
  type TrackedSession,
} from './types.ts';

export interface SessionSighting {
  readonly id: string;
  readonly projectId: number;
  readonly tmuxTarget: string | null;
  readonly tmuxSocket: string | null;
  readonly tmuxServerPid: number | null;
  readonly cardIdHint: number | null;
  readonly title?: SessionTitle | null;
  readonly claudePid?: number | null;
  readonly cwd?: string | null;
  readonly claudeArgs?: readonly string[] | null;
  readonly claudeArgsOfNewLaunch?: boolean;
}

function outranks(title: SessionTitle, session: Session): boolean {
  if (session.titleKind === null) return true;
  return sessionTitleKinds.indexOf(title.kind) >= sessionTitleKinds.indexOf(session.titleKind);
}

function keepTitle(db: DatabaseSync, session: Session, title: SessionTitle | null): Session {
  if (title === null || !outranks(title, session)) return session;
  if (title.text === session.title && title.kind === session.titleKind) return session;
  const row = db
    .prepare('UPDATE session SET title = ?, title_kind = ? WHERE id = ? RETURNING *')
    .get(title.text, title.kind, session.id);
  return toSession(column.requireRow(row, () => new SessionNotFound(session.id)));
}

export function recordSession(db: DatabaseSync, sighting: SessionSighting): Session {
  return inTransaction(db, () => {
    db.prepare(
      `INSERT INTO session (id, project_id, tmux_target, tmux_socket, tmux_server_pid, claude_pid, cwd, claude_args)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         last_activity_at = ${nowSql},
         tmux_target = excluded.tmux_target,
         tmux_socket = excluded.tmux_socket,
         tmux_server_pid = excluded.tmux_server_pid,
         claude_pid = excluded.claude_pid,
         cwd = coalesce(excluded.cwd, session.cwd),
         claude_args = CASE WHEN ? THEN coalesce(excluded.claude_args, session.claude_args)
           ELSE coalesce(session.claude_args, excluded.claude_args) END,
         run_started_at = CASE WHEN session.state = 'ended' THEN ${nowSql} ELSE session.run_started_at END,
         running_agents = CASE WHEN session.state = 'ended' THEN 0 ELSE session.running_agents END,
         state = CASE WHEN session.state = 'ended' THEN 'idle' ELSE session.state END`,
    ).run(
      sighting.id,
      sighting.projectId,
      sighting.tmuxTarget,
      sighting.tmuxSocket,
      sighting.tmuxServerPid,
      sighting.claudePid ?? null,
      sighting.cwd ?? null,
      sighting.claudeArgs == null ? null : JSON.stringify(sighting.claudeArgs),
      sighting.claudeArgsOfNewLaunch === true ? 1 : 0,
    );
    const session = keepTitle(db, getSession(db, sighting.id), sighting.title ?? null);
    const hint = sighting.cardIdHint;
    if (session.cardId === null && hint !== null && cardExists(db, hint)) {
      return attachSessionToCard(db, session.id, hint);
    }
    return session;
  });
}

export interface SessionLaunch {
  readonly tmuxTarget: string;
  readonly tmuxSocket: string;
  readonly tmuxServerPid: number | null;
  readonly claudePid: number | null;
}

export function recordLaunch(db: DatabaseSync, sessionId: string, launch: SessionLaunch): Session {
  const row = db
    .prepare(
      `UPDATE session SET tmux_target = ?, tmux_socket = ?, tmux_server_pid = ?, claude_pid = ?,
         state = CASE WHEN state = 'ended' THEN 'idle' ELSE state END
       WHERE id = ? RETURNING *`,
    )
    .get(launch.tmuxTarget, launch.tmuxSocket, launch.tmuxServerPid, launch.claudePid, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function recordRunStart(db: DatabaseSync, sessionId: string): Session {
  const row = db
    .prepare(
      `UPDATE session SET run_started_at = ${nowSql}, running_agents = 0 WHERE id = ? RETURNING *`,
    )
    .get(sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function rememberClaudeArgs(
  db: DatabaseSync,
  sessionId: string,
  claudeArgs: readonly string[],
): Session {
  db.prepare('UPDATE session SET claude_args = ? WHERE id = ? AND claude_args IS NULL').run(
    JSON.stringify(claudeArgs),
    sessionId,
  );
  return getSession(db, sessionId);
}

export function replaceClaudeArgs(
  db: DatabaseSync,
  sessionId: string,
  claudeArgs: readonly string[],
): Session {
  db.prepare('UPDATE session SET claude_args = ? WHERE id = ?').run(
    JSON.stringify(claudeArgs),
    sessionId,
  );
  return getSession(db, sessionId);
}

export function pidSightedLaterByAnotherSession(
  db: DatabaseSync,
  sessionId: string,
  claudePid: number,
): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM session AS other, session AS this
       WHERE this.id = ? AND other.id != this.id AND other.claude_pid = ?
         AND other.last_activity_at >= this.last_activity_at
       LIMIT 1`,
    )
    .get(sessionId, claudePid);
  return row !== undefined;
}

export function pidRecordedByAnotherSession(
  db: DatabaseSync,
  sessionId: string,
  claudePid: number,
): boolean {
  const row = db
    .prepare('SELECT 1 FROM session WHERE id != ? AND claude_pid = ? LIMIT 1')
    .get(sessionId, claudePid);
  return row !== undefined;
}

export function sessionIconsInUse(db: DatabaseSync): Set<string> {
  const rows = db.prepare('SELECT DISTINCT icon FROM session WHERE icon IS NOT NULL').all();
  return new Set(rows.map((row) => column.text(row, 'icon')));
}

export function setSessionIcon(db: DatabaseSync, sessionId: string, icon: string | null): Session {
  if (icon !== null && !isSessionIcon(icon)) throw new InvalidSessionIcon();
  const row = db
    .prepare('UPDATE session SET icon = ? WHERE id = ? RETURNING *')
    .get(icon, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function getSession(db: DatabaseSync, sessionId: string): Session {
  const row = db.prepare('SELECT * FROM session WHERE id = ?').get(sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

const keptWhilePaused = (state: string) =>
  `CASE WHEN state = 'paused' THEN 'paused' ELSE ${state} END`;

function questionKeptWith(newState: string): string {
  return `asking_message = CASE WHEN ${newState} = 'asking' THEN asking_message END`;
}

function pauseKeptWith(newState: string): string {
  return `pause_reason = CASE WHEN ${newState} = 'paused' THEN pause_reason END,
    paused_until = CASE WHEN ${newState} = 'paused' THEN paused_until END`;
}

export function setSessionState(db: DatabaseSync, sessionId: string, state: SessionState): Session {
  const newState = state === 'asking' || state === 'done' ? keptWhilePaused('?1') : '?1';
  const row = db
    .prepare(
      `UPDATE session SET state = ${newState}, ${pauseKeptWith(newState)},
         ${questionKeptWith(newState)}, last_activity_at = ${nowSql}
       WHERE id = ?2 RETURNING *`,
    )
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
      `UPDATE session SET state = ${keptWhilePaused("'done'")}, asking_message = NULL, last_message = coalesce(?, last_message), last_activity_at = ${nowSql} WHERE id = ? RETURNING *`,
    )
    .get(lastMessage, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function recordReplyBeforeStop(
  db: DatabaseSync,
  sessionId: string,
  lastMessage: string,
): void {
  db.prepare(`UPDATE session SET last_message = ?, last_activity_at = ${nowSql} WHERE id = ?`).run(
    lastMessage,
    sessionId,
  );
}

export function recordRunningAgents(db: DatabaseSync, sessionId: string, count: number): void {
  db.prepare('UPDATE session SET running_agents = ?1 WHERE id = ?2 AND running_agents != ?1').run(
    count,
    sessionId,
  );
}

export function recordQuestion(
  db: DatabaseSync,
  sessionId: string,
  message: string | null,
): Session {
  const row = db
    .prepare(
      `UPDATE session SET state = ${keptWhilePaused("'asking'")},
         asking_message = CASE WHEN state = 'paused' THEN NULL ELSE ? END,
         last_activity_at = ${nowSql}
       WHERE id = ? RETURNING *`,
    )
    .get(message, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function markReplySeen(db: DatabaseSync, sessionId: string): Session {
  db.prepare("UPDATE session SET state = 'idle' WHERE id = ? AND state = 'done'").run(sessionId);
  return getSession(db, sessionId);
}

const minuteOf = (time: string) => `substr(${time}, 1, 16)`;

const toolActivityChangesSession = `id = ?1 AND state NOT IN ('paused', 'ended')
  AND (state != 'asking' OR ?2)
  AND (state NOT IN ('done', 'idle') OR NOT ?3)
  AND (state != 'working' OR ${minuteOf('last_activity_at')} != ${minuteOf(nowSql)})`;

export interface ToolActivity {
  readonly endsAsking: boolean;
  readonly fromSubagent: boolean;
}

export function recordToolActivity(
  db: DatabaseSync,
  sessionId: string,
  activity: ToolActivity,
): void {
  const endsAsking = activity.endsAsking ? 1 : 0;
  const fromSubagent = activity.fromSubagent ? 1 : 0;
  const due = db
    .prepare(`SELECT 1 FROM session WHERE ${toolActivityChangesSession}`)
    .get(sessionId, endsAsking, fromSubagent);
  if (due === undefined) return;
  db.prepare(
    `UPDATE session SET state = 'working', asking_message = NULL, last_activity_at = ${nowSql}
     WHERE ${toolActivityChangesSession}`,
  ).run(sessionId, endsAsking, fromSubagent);
}

export function pauseSession(
  db: DatabaseSync,
  sessionId: string,
  reason: PauseReason,
  until: string | null,
): Session {
  const row = db
    .prepare(
      `UPDATE session SET state = 'paused', asking_message = NULL, pause_reason = ?, paused_until = ?,
         last_activity_at = ${nowSql}
       WHERE id = ? RETURNING *`,
    )
    .get(reason, until, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function clearPause(db: DatabaseSync, sessionId: string): Session {
  const row = db
    .prepare(
      `UPDATE session SET state = CASE WHEN state = 'paused' THEN 'idle' ELSE state END,
         pause_reason = NULL, paused_until = NULL
       WHERE id = ? RETURNING *`,
    )
    .get(sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
}

export function usagePausesDue(db: DatabaseSync, now: Date): Session[] {
  return db
    .prepare(
      `SELECT * FROM session
       WHERE state = 'paused' AND pause_reason = 'usage' AND paused_until <= ?
       ORDER BY paused_until, rowid`,
    )
    .all(now.toISOString())
    .map(toSession);
}

export interface SessionReadings {
  readonly contextPercent: number | null;
  readonly costUsd: number | null;
}

export function recordSessionReadings(
  db: DatabaseSync,
  sessionId: string,
  readings: SessionReadings,
): boolean {
  const result = db
    .prepare(
      `UPDATE session SET context_percent = ?1, cost_usd = ?2
       WHERE id = ?3 AND (context_percent IS NOT ?1 OR cost_usd IS NOT ?2)`,
    )
    .run(readings.contextPercent, readings.costUsd, sessionId);
  return Number(result.changes) > 0;
}

export function attachSessionToCard(db: DatabaseSync, sessionId: string, cardId: number): Session {
  return inTransaction(db, () => {
    setCardStatus(db, cardId, 'in_progress');
    const row = db
      .prepare(
        `UPDATE session SET
           icon = CASE WHEN card_id IS ?1 THEN icon ELSE coalesce(icon, (
             SELECT earlier.icon FROM session AS earlier
             WHERE earlier.card_id = ?1 AND earlier.id != session.id
             ORDER BY earlier.started_at DESC, earlier.rowid DESC LIMIT 1)) END,
           card_id = ?1
         WHERE id = ?2 RETURNING *`,
      )
      .get(cardId, sessionId);
    const session = toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
    recordSessionOfDeviceCard(db, sessionId, cardId);
    return session;
  });
}

export function recordCardContext(
  db: DatabaseSync,
  sessionId: string,
  cardId: number | null,
): Session {
  const row = db
    .prepare('UPDATE session SET context_card_id = ? WHERE id = ? RETURNING *')
    .get(cardId, sessionId);
  return toSession(column.requireRow(row, () => new SessionNotFound(sessionId)));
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

export interface SessionFilter {
  readonly spaceId?: number;
  readonly onlySessionIds?: readonly string[];
}

export function listLiveSessions(db: DatabaseSync, filter: SessionFilter = {}): SessionSummary[] {
  const inSpace =
    filter.spaceId === undefined ? '' : `AND ${spaceMembershipSql('project_path', '?')}`;
  const onlyChosen =
    filter.onlySessionIds === undefined ? '' : 'AND session.id IN (SELECT value FROM json_each(?))';
  return db
    .prepare(
      `SELECT * FROM (
         SELECT session.*, project.name AS project_name, project.path AS project_path,
           card.title AS card_title, session.rowid AS session_order,
           row_number() OVER (
             PARTITION BY coalesce('card ' || session.card_id, 'session ' || session.id)
             ORDER BY session.last_activity_at DESC, session.rowid DESC
           ) AS rank_in_card
         FROM session
         JOIN project ON project.id = session.project_id
         LEFT JOIN card ON card.id = session.card_id
         WHERE session.state != 'ended' ${onlyChosen}
       )
       WHERE rank_in_card = 1 ${inSpace}
       ORDER BY last_activity_at DESC, session_order DESC`,
    )
    .all(
      ...(filter.onlySessionIds === undefined ? [] : [JSON.stringify(filter.onlySessionIds)]),
      ...(filter.spaceId === undefined ? [] : [filter.spaceId]),
    )
    .map((row) => ({
      session: toSession(row),
      projectName: column.text(row, 'project_name'),
      projectPath: column.text(row, 'project_path'),
      cardTitle: column.nullableText(row, 'card_title'),
    }));
}

const sessionCardTitleLength = 60;

function cutCardTitle(text: string): string {
  return Array.from(text).slice(0, sessionCardTitleLength).join('').trimEnd();
}

function cardTitleForSession(session: Session, projectName: string): string {
  const title = session.title?.trim() ?? '';
  if (title !== '') return title;
  const firstLine = (session.lastMessage ?? '').split('\n', 1)[0]?.trim() ?? '';
  if (firstLine === '') return `Session in ${projectName}`;
  return cutCardTitle(firstLine);
}

export function createCardForSession(db: DatabaseSync, sessionId: string): CardView {
  return inTransaction(db, () => {
    const session = getSession(db, sessionId);
    if (session.cardId !== null) throw new SessionAlreadyHasCard(sessionId, session.cardId);
    const project = getProject(db, session.projectId);
    const card = createCard(db, {
      projectId: project.id,
      title: cardTitleForSession(session, project.name),
      createdBy: 'user',
    });
    attachSessionToCard(db, sessionId, card.id);
    return getCardView(db, card.id);
  });
}

export interface MachineSessionAdoption {
  readonly sessionId: string;
  readonly projectPath: string;
  readonly cwd: string;
  readonly title: SessionTitle | null;
  readonly fallbackTitle: string;
}

export interface MadeByAdoption {
  readonly projectId: number | null;
  readonly sessionId: string | null;
  readonly cardId: number | null;
}

export interface MachineAdoptionResult {
  readonly view: CardView;
  readonly made: MadeByAdoption;
}

export function isTracked(db: DatabaseSync, sessionId: string): boolean {
  return db.prepare('SELECT 1 FROM session WHERE id = ?').get(sessionId) !== undefined;
}

function findSession(db: DatabaseSync, sessionId: string): Session | null {
  const row = db.prepare('SELECT * FROM session WHERE id = ?').get(sessionId);
  return row === undefined ? null : toSession(row);
}

function bindNewCard(db: DatabaseSync, session: Session, title: string): CardView {
  const card = createCard(db, { projectId: session.projectId, title, createdBy: 'user' });
  attachSessionToCard(db, session.id, card.id);
  return getCardView(db, card.id);
}

const nothingMade: MadeByAdoption = { projectId: null, sessionId: null, cardId: null };

export function adoptMachineSession(
  db: DatabaseSync,
  adoption: MachineSessionAdoption,
): MachineAdoptionResult {
  return inTransaction(db, () => {
    const title = cutCardTitle(adoption.title?.text ?? adoption.fallbackTitle);
    const tracked = findSession(db, adoption.sessionId);
    if (tracked !== null) {
      db.prepare('UPDATE session SET cwd = coalesce(cwd, ?) WHERE id = ?').run(
        adoption.cwd,
        tracked.id,
      );
    }
    if (tracked?.cardId != null) {
      return { view: getCardView(db, tracked.cardId), made: nothingMade };
    }
    if (tracked !== null) {
      const view = bindNewCard(db, keepTitle(db, tracked, adoption.title), title);
      return { view, made: { ...nothingMade, cardId: view.card.id } };
    }
    const knownProject = findProjectByPath(db, adoption.projectPath);
    const project = knownProject ?? ensureProject(db, adoption.projectPath);
    const row = db
      .prepare(
        `INSERT INTO session (id, project_id, state, title, title_kind, cwd)
         VALUES (?, ?, 'ended', ?, ?, ?) RETURNING *`,
      )
      .get(
        adoption.sessionId,
        project.id,
        adoption.title?.text ?? null,
        adoption.title?.kind ?? null,
        adoption.cwd,
      );
    const view = bindNewCard(
      db,
      toSession(column.requireRow(row, () => new SessionNotFound(adoption.sessionId))),
      title,
    );
    return {
      view,
      made: {
        projectId: knownProject === undefined ? project.id : null,
        sessionId: adoption.sessionId,
        cardId: view.card.id,
      },
    };
  });
}

export function undoMachineAdoption(db: DatabaseSync, made: MadeByAdoption): void {
  inTransaction(db, () => {
    if (made.sessionId !== null) db.prepare('DELETE FROM session WHERE id = ?').run(made.sessionId);
    if (made.cardId !== null) {
      db.prepare('UPDATE session SET card_id = NULL WHERE card_id = ?').run(made.cardId);
      db.prepare('DELETE FROM card WHERE id = ?').run(made.cardId);
    }
    if (made.projectId !== null) {
      db.prepare(
        `DELETE FROM project WHERE id = ?1
           AND NOT EXISTS (SELECT 1 FROM card WHERE project_id = ?1)
           AND NOT EXISTS (SELECT 1 FROM session WHERE project_id = ?1)`,
      ).run(made.projectId);
    }
  });
}

export function listSessionFoldersByRecency(db: DatabaseSync): string[] {
  return db
    .prepare(
      `SELECT coalesce(session.cwd, project.path) AS folder, max(session.last_activity_at) AS last_at
       FROM session JOIN project ON project.id = session.project_id
       GROUP BY folder
       ORDER BY last_at DESC, folder`,
    )
    .all()
    .map((row) => column.text(row, 'folder'));
}

export function listTrackedSessions(db: DatabaseSync): TrackedSession[] {
  return db
    .prepare(
      `SELECT session.id, session.state, session.card_id, card.title AS card_title
       FROM session LEFT JOIN card ON card.id = session.card_id
       ORDER BY session.id`,
    )
    .all()
    .map((row) => ({
      id: column.text(row, 'id'),
      state: column.oneOf(row, 'state', sessionStates),
      cardId: column.nullableInteger(row, 'card_id'),
      cardTitle: column.nullableText(row, 'card_title'),
    }));
}

export function toSession(row: column.Row): Session {
  return {
    id: column.text(row, 'id'),
    projectId: column.integer(row, 'project_id'),
    cardId: column.nullableInteger(row, 'card_id'),
    tmuxTarget: column.nullableText(row, 'tmux_target'),
    tmuxSocket: column.nullableText(row, 'tmux_socket'),
    tmuxServerPid: column.nullableInteger(row, 'tmux_server_pid'),
    state: column.oneOf(row, 'state', sessionStates),
    startedAt: column.text(row, 'started_at'),
    runStartedAt: column.nullableText(row, 'run_started_at') ?? column.text(row, 'started_at'),
    lastActivityAt: column.text(row, 'last_activity_at'),
    lastMessage: column.nullableText(row, 'last_message'),
    title: column.nullableText(row, 'title'),
    titleKind: column.nullableOneOf(row, 'title_kind', sessionTitleKinds),
    claudePid: column.nullableInteger(row, 'claude_pid'),
    contextCardId: column.nullableInteger(row, 'context_card_id'),
    pausedUntil: column.nullableText(row, 'paused_until'),
    pauseReason: column.nullableOneOf(row, 'pause_reason', pauseReasons),
    contextPercent: column.nullableNumber(row, 'context_percent'),
    costUsd: column.nullableNumber(row, 'cost_usd'),
    cwd: column.nullableText(row, 'cwd'),
    askingMessage: column.nullableText(row, 'asking_message'),
    claudeArgs: column.nullableTextList(row, 'claude_args'),
    icon: column.nullableText(row, 'icon'),
    runningAgents: column.integer(row, 'running_agents'),
  };
}

export function endSessionsMissingFrom(
  db: DatabaseSync,
  socketPath: string,
  serverPid: number,
  liveTargets: ReadonlySet<string>,
): number {
  return inTransaction(db, () => {
    const candidates = db
      .prepare(
        `SELECT id, tmux_target, tmux_server_pid FROM session
         WHERE state != 'ended' AND tmux_target IS NOT NULL AND tmux_socket = ?`,
      )
      .all(socketPath);
    const vanished = candidates.filter((row) => {
      const recordedPid = row['tmux_server_pid'];
      const restarted =
        recordedPid !== null && recordedPid !== undefined && recordedPid !== serverPid;
      return restarted || !liveTargets.has(String(row['tmux_target']));
    });
    const end = db.prepare(
      `UPDATE session SET state = 'ended', asking_message = NULL, last_activity_at = ${nowSql} WHERE id = ?`,
    );
    for (const row of vanished) end.run(String(row['id']));
    return vanished.length;
  });
}

export function tmuxSocketsInUse(db: DatabaseSync): string[] {
  return db
    .prepare(
      `SELECT DISTINCT tmux_socket FROM session
       WHERE state != 'ended' AND tmux_target IS NOT NULL AND tmux_socket IS NOT NULL
       ORDER BY tmux_socket`,
    )
    .all()
    .map((row) => String(row['tmux_socket']));
}

export function tmuxSocketsRecorded(db: DatabaseSync): string[] {
  return db
    .prepare(
      'SELECT DISTINCT tmux_socket FROM session WHERE tmux_socket IS NOT NULL ORDER BY tmux_socket',
    )
    .all()
    .map((row) => String(row['tmux_socket']));
}
