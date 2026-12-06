import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { DeviceNotFound, SessionNotFound } from './errors.ts';
import { inTransaction } from './transaction.ts';
import { type DevicePermissions, deviceSessionReaches } from './types.ts';

export const fullAccess: DevicePermissions = {
  access: 'full',
  sees: 'own',
  selectedSessionIds: [],
  canCreateSessions: true,
  allowedFolders: [],
  sessionLimit: null,
};

export interface DeviceReach {
  readonly sessionIds: ReadonlySet<string>;
  readonly cardIds: ReadonlySet<number>;
}

function requireActiveDevice(db: DatabaseSync, deviceId: number): void {
  const row = db.prepare('SELECT 1 FROM device WHERE id = ? AND revoked_at IS NULL').get(deviceId);
  if (row === undefined) throw new DeviceNotFound(deviceId);
}

export function devicePermissionsOf(db: DatabaseSync, deviceId: number): DevicePermissions {
  const row = db.prepare('SELECT * FROM device_permission WHERE device_id = ?').get(deviceId);
  if (row === undefined) return fullAccess;
  return {
    access: 'limited',
    sees: column.oneOf(row, 'sees', deviceSessionReaches),
    selectedSessionIds: db
      .prepare(
        'SELECT session_id FROM device_chosen_session WHERE device_id = ? ORDER BY session_id',
      )
      .all(deviceId)
      .map((chosen) => column.text(chosen, 'session_id')),
    canCreateSessions: column.integer(row, 'can_create_sessions') === 1,
    allowedFolders: db
      .prepare('SELECT folder FROM device_folder WHERE device_id = ? ORDER BY folder')
      .all(deviceId)
      .map((allowed) => column.text(allowed, 'folder')),
    sessionLimit: column.nullableInteger(row, 'session_limit'),
  };
}

export function setDevicePermissions(
  db: DatabaseSync,
  deviceId: number,
  permissions: DevicePermissions,
): DevicePermissions {
  return inTransaction(db, () => {
    requireActiveDevice(db, deviceId);
    db.prepare('DELETE FROM device_permission WHERE device_id = ?').run(deviceId);
    if (permissions.access === 'full') return devicePermissionsOf(db, deviceId);
    db.prepare(
      'INSERT INTO device_permission (device_id, sees, can_create_sessions, session_limit) VALUES (?, ?, ?, ?)',
    ).run(
      deviceId,
      permissions.sees,
      permissions.canCreateSessions ? 1 : 0,
      permissions.sessionLimit,
    );
    const addFolder = db.prepare('INSERT INTO device_folder (device_id, folder) VALUES (?, ?)');
    for (const folder of new Set(permissions.allowedFolders)) addFolder.run(deviceId, folder);
    if (permissions.sees === 'selected') {
      const choose = db.prepare(
        'INSERT INTO device_chosen_session (device_id, session_id) VALUES (?, ?)',
      );
      for (const sessionId of new Set(permissions.selectedSessionIds)) {
        if (db.prepare('SELECT 1 FROM session WHERE id = ?').get(sessionId) === undefined) {
          throw new SessionNotFound(sessionId);
        }
        choose.run(deviceId, sessionId);
      }
    }
    return devicePermissionsOf(db, deviceId);
  });
}

export function recordCardCreatedByDevice(
  db: DatabaseSync,
  cardId: number,
  deviceId: number,
): void {
  db.prepare('INSERT INTO device_created_card (card_id, device_id) VALUES (?, ?)').run(
    cardId,
    deviceId,
  );
}

export function recordSessionOfDeviceCard(
  db: DatabaseSync,
  sessionId: string,
  cardId: number,
): void {
  db.prepare(
    `INSERT INTO device_created_session (session_id, device_id)
     SELECT ?, device_id FROM device_created_card WHERE card_id = ?
     ON CONFLICT (session_id) DO NOTHING`,
  ).run(sessionId, cardId);
}

export function cardCreatedByDevice(db: DatabaseSync, cardId: number, deviceId: number): boolean {
  return (
    db
      .prepare('SELECT 1 FROM device_created_card WHERE card_id = ? AND device_id = ?')
      .get(cardId, deviceId) !== undefined
  );
}

export function sessionCreatedByDevice(
  db: DatabaseSync,
  sessionId: string,
  deviceId: number,
): boolean {
  return (
    db
      .prepare('SELECT 1 FROM device_created_session WHERE session_id = ? AND device_id = ?')
      .get(sessionId, deviceId) !== undefined
  );
}

export function reachOfDevice(
  db: DatabaseSync,
  deviceId: number,
  permissions: DevicePermissions,
): DeviceReach {
  const chosen =
    permissions.sees === 'selected'
      ? 'UNION SELECT session_id FROM device_chosen_session WHERE device_id = ?1'
      : '';
  const rows = db
    .prepare(
      `WITH allowed (session_id) AS (
         SELECT session_id FROM device_created_session WHERE device_id = ?1
         ${chosen}
       ),
       cards (card_id) AS (
         SELECT card_id FROM device_created_card WHERE device_id = ?1
         UNION SELECT session.card_id FROM session JOIN allowed ON allowed.session_id = session.id
           WHERE session.card_id IS NOT NULL
       )
       SELECT 'card' AS kind, card_id AS id FROM cards
       UNION ALL SELECT 'session', session_id FROM allowed
       UNION ALL SELECT 'session', session.id FROM session JOIN cards ON cards.card_id = session.card_id`,
    )
    .all(deviceId);
  const sessionIds = new Set<string>();
  const cardIds = new Set<number>();
  for (const row of rows) {
    if (column.text(row, 'kind') === 'card') cardIds.add(column.integer(row, 'id'));
    else sessionIds.add(column.text(row, 'id'));
  }
  return { sessionIds, cardIds };
}

export function liveSessionCountOfDevice(db: DatabaseSync, deviceId: number): number {
  const row = db
    .prepare(
      `SELECT count(*) AS live FROM device_created_session
       JOIN session ON session.id = device_created_session.session_id
       WHERE device_created_session.device_id = ? AND session.state != 'ended'`,
    )
    .get(deviceId);
  return column.integer(
    column.requireRow(row, () => new TypeError('Counting returned no row')),
    'live',
  );
}

export function cardsWithoutSessionOfDevice(db: DatabaseSync, deviceId: number): number[] {
  return db
    .prepare(
      `SELECT card_id FROM device_created_card
       WHERE device_id = ? AND NOT EXISTS (
         SELECT 1 FROM session WHERE session.card_id = device_created_card.card_id)`,
    )
    .all(deviceId)
    .map((row) => column.integer(row, 'card_id'));
}
