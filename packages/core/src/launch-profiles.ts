import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { LaunchProfileNameTaken, LaunchProfileNotFound, SessionNotFound } from './errors.ts';
import { inTransaction } from './transaction.ts';
import type { LaunchProfile, LaunchProfileFields } from './types.ts';

function environmentOf(stored: string): Record<string, string> {
  const value: unknown = JSON.parse(stored);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('The stored environment of a launch profile is not an object');
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

function toLaunchProfile(row: column.Row): LaunchProfile {
  return {
    id: column.integer(row, 'id'),
    name: column.text(row, 'name'),
    command: column.text(row, 'command'),
    environment: environmentOf(column.text(row, 'env')),
    args: column.nullableTextList(row, 'args') ?? [],
    createdAt: column.text(row, 'created_at'),
  };
}

function nameTaken(db: DatabaseSync, name: string, exceptId: number | null): boolean {
  return (
    db
      .prepare('SELECT 1 FROM launch_profile WHERE name = ? COLLATE NOCASE AND id IS NOT ?')
      .get(name, exceptId) !== undefined
  );
}

export function listLaunchProfiles(db: DatabaseSync): LaunchProfile[] {
  return db
    .prepare('SELECT * FROM launch_profile ORDER BY name COLLATE NOCASE, id')
    .all()
    .map(toLaunchProfile);
}

export function getLaunchProfile(db: DatabaseSync, profileId: number): LaunchProfile {
  const row = db.prepare('SELECT * FROM launch_profile WHERE id = ?').get(profileId);
  return toLaunchProfile(column.requireRow(row, () => new LaunchProfileNotFound(profileId)));
}

export function launchProfileNamed(db: DatabaseSync, name: string): LaunchProfile {
  const row = db.prepare('SELECT * FROM launch_profile WHERE name = ? COLLATE NOCASE').get(name);
  return toLaunchProfile(column.requireRow(row, () => new LaunchProfileNotFound(name)));
}

export function createLaunchProfile(db: DatabaseSync, fields: LaunchProfileFields): LaunchProfile {
  return inTransaction(db, () => {
    if (nameTaken(db, fields.name, null)) throw new LaunchProfileNameTaken(fields.name);
    const row = db
      .prepare(
        'INSERT INTO launch_profile (name, command, env, args) VALUES (?, ?, ?, ?) RETURNING *',
      )
      .get(
        fields.name,
        fields.command,
        JSON.stringify(fields.environment),
        JSON.stringify(fields.args),
      );
    return toLaunchProfile(column.requireRow(row, () => new LaunchProfileNotFound(fields.name)));
  });
}

export function updateLaunchProfile(
  db: DatabaseSync,
  profileId: number,
  fields: LaunchProfileFields,
): LaunchProfile {
  return inTransaction(db, () => {
    getLaunchProfile(db, profileId);
    if (nameTaken(db, fields.name, profileId)) throw new LaunchProfileNameTaken(fields.name);
    const row = db
      .prepare(
        'UPDATE launch_profile SET name = ?, command = ?, env = ?, args = ? WHERE id = ? RETURNING *',
      )
      .get(
        fields.name,
        fields.command,
        JSON.stringify(fields.environment),
        JSON.stringify(fields.args),
        profileId,
      );
    return toLaunchProfile(column.requireRow(row, () => new LaunchProfileNotFound(profileId)));
  });
}

export function deleteLaunchProfile(db: DatabaseSync, profileId: number): void {
  inTransaction(db, () => {
    getLaunchProfile(db, profileId);
    db.prepare('UPDATE session SET launch_profile_id = NULL WHERE launch_profile_id = ?').run(
      profileId,
    );
    db.prepare('DELETE FROM launch_profile WHERE id = ?').run(profileId);
  });
}

export function sessionCountOfLaunchProfile(db: DatabaseSync, profileId: number): number {
  const row = db
    .prepare('SELECT count(*) AS sessions FROM session WHERE launch_profile_id = ?')
    .get(profileId);
  return row === undefined ? 0 : column.integer(row, 'sessions');
}

export function sessionLaunchProfileId(db: DatabaseSync, sessionId: string): number | null {
  const row = db.prepare('SELECT launch_profile_id FROM session WHERE id = ?').get(sessionId);
  if (row === undefined) throw new SessionNotFound(sessionId);
  return column.nullableInteger(row, 'launch_profile_id');
}

export function setSessionLaunchProfile(
  db: DatabaseSync,
  sessionId: string,
  profileId: number | null,
): void {
  inTransaction(db, () => {
    if (profileId !== null) getLaunchProfile(db, profileId);
    const result = db
      .prepare('UPDATE session SET launch_profile_id = ? WHERE id = ?')
      .run(profileId, sessionId);
    if (result.changes === 0) throw new SessionNotFound(sessionId);
  });
}

export function recordLaunchedProfile(
  db: DatabaseSync,
  sessionId: string,
  profileId: number,
): void {
  db.prepare(
    `UPDATE session SET launch_profile_id = ?
     WHERE id = ? AND EXISTS (SELECT 1 FROM launch_profile WHERE id = ?)`,
  ).run(profileId, sessionId, profileId);
}

export function launchProfileOfSession(db: DatabaseSync, sessionId: string): LaunchProfile | null {
  const row = db
    .prepare(
      `SELECT launch_profile.* FROM session
       JOIN launch_profile ON launch_profile.id = session.launch_profile_id
       WHERE session.id = ?`,
    )
    .get(sessionId);
  return row === undefined ? null : toLaunchProfile(row);
}
