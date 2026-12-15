import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { devicePermissionsOf, setDevicePermissions } from './device-permissions.ts';
import { DeviceNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';
import type { Device, DevicePermissions } from './types.ts';

export interface DeviceInput {
  readonly name: string;
  readonly tokenHash: string;
  readonly permissions?: DevicePermissions;
}

export interface DeviceHash {
  readonly id: number;
  readonly tokenHash: string;
}

const deviceColumns = 'id, name, created_at, paired_at, last_seen_at, signed_out_at';

function deviceOf(db: DatabaseSync, row: column.Row): Device {
  const id = column.integer(row, 'id');
  return {
    id,
    name: column.text(row, 'name'),
    createdAt: column.text(row, 'created_at'),
    pairedAt: column.text(row, 'paired_at'),
    lastSeenAt: column.nullableText(row, 'last_seen_at'),
    signedOutAt: column.nullableText(row, 'signed_out_at'),
    permissions: devicePermissionsOf(db, id),
  };
}

export function addDevice(db: DatabaseSync, input: DeviceInput): Device {
  return inTransaction(db, () => {
    const row = db
      .prepare(
        `INSERT INTO device (name, token_hash, paired_at) VALUES (?, ?, ${nowSql}) RETURNING ${deviceColumns}`,
      )
      .get(input.name, input.tokenHash);
    const stored = column.requireRow(row, () => new Error('The device was not stored'));
    if (input.permissions !== undefined) {
      setDevicePermissions(db, column.integer(stored, 'id'), input.permissions);
    }
    return deviceOf(db, stored);
  });
}

export function listDevices(db: DatabaseSync): Device[] {
  return db
    .prepare(`SELECT ${deviceColumns} FROM device WHERE revoked_at IS NULL ORDER BY created_at, id`)
    .all()
    .map((row) => deviceOf(db, row));
}

export function activeDeviceHashes(db: DatabaseSync): DeviceHash[] {
  return db
    .prepare(
      'SELECT id, token_hash FROM device WHERE revoked_at IS NULL AND signed_out_at IS NULL ORDER BY id',
    )
    .all()
    .map((row) => ({ id: column.integer(row, 'id'), tokenHash: column.text(row, 'token_hash') }));
}

export function markDeviceSeen(db: DatabaseSync, deviceId: number): void {
  db.prepare(`UPDATE device SET last_seen_at = ${nowSql} WHERE id = ?`).run(deviceId);
}

export function renameDevice(db: DatabaseSync, deviceId: number, name: string): void {
  const { changes } = db
    .prepare('UPDATE device SET name = ? WHERE id = ? AND revoked_at IS NULL')
    .run(name, deviceId);
  if (Number(changes) === 0) throw new DeviceNotFound(deviceId);
}

export function revokeDevice(db: DatabaseSync, deviceId: number): void {
  const { changes } = db
    .prepare(`UPDATE device SET revoked_at = ${nowSql} WHERE id = ? AND revoked_at IS NULL`)
    .run(deviceId);
  if (Number(changes) === 0) throw new DeviceNotFound(deviceId);
}

export function signOutDevice(db: DatabaseSync, deviceId: number): void {
  const { changes } = db
    .prepare(
      `UPDATE device SET signed_out_at = ${nowSql} WHERE id = ? AND revoked_at IS NULL AND signed_out_at IS NULL`,
    )
    .run(deviceId);
  if (Number(changes) === 0) throw new DeviceNotFound(deviceId);
}

export function replaceDeviceToken(db: DatabaseSync, deviceId: number, tokenHash: string): void {
  const { changes } = db
    .prepare(
      `UPDATE device SET token_hash = ?, paired_at = ${nowSql}, last_seen_at = ${nowSql}, signed_out_at = NULL WHERE id = ? AND revoked_at IS NULL`,
    )
    .run(tokenHash, deviceId);
  if (Number(changes) === 0) throw new DeviceNotFound(deviceId);
}
