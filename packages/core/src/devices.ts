import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { DeviceNotFound } from './errors.ts';
import { nowSql } from './sql.ts';
import type { Device } from './types.ts';

export interface DeviceInput {
  readonly name: string;
  readonly tokenHash: string;
}

export interface DeviceHash {
  readonly id: number;
  readonly tokenHash: string;
}

function deviceOf(row: column.Row): Device {
  return {
    id: column.integer(row, 'id'),
    name: column.text(row, 'name'),
    createdAt: column.text(row, 'created_at'),
    lastSeenAt: column.nullableText(row, 'last_seen_at'),
  };
}

export function addDevice(db: DatabaseSync, input: DeviceInput): Device {
  const row = db
    .prepare(
      'INSERT INTO device (name, token_hash) VALUES (?, ?) RETURNING id, name, created_at, last_seen_at',
    )
    .get(input.name, input.tokenHash);
  return deviceOf(column.requireRow(row, () => new Error('The device was not stored')));
}

export function listDevices(db: DatabaseSync): Device[] {
  return db
    .prepare(
      'SELECT id, name, created_at, last_seen_at FROM device WHERE revoked_at IS NULL ORDER BY created_at, id',
    )
    .all()
    .map(deviceOf);
}

export function activeDeviceHashes(db: DatabaseSync): DeviceHash[] {
  return db
    .prepare('SELECT id, token_hash FROM device WHERE revoked_at IS NULL ORDER BY id')
    .all()
    .map((row) => ({ id: column.integer(row, 'id'), tokenHash: column.text(row, 'token_hash') }));
}

export function markDeviceSeen(db: DatabaseSync, deviceId: number): void {
  db.prepare(`UPDATE device SET last_seen_at = ${nowSql} WHERE id = ?`).run(deviceId);
}

export function revokeDevice(db: DatabaseSync, deviceId: number): void {
  const { changes } = db
    .prepare(`UPDATE device SET revoked_at = ${nowSql} WHERE id = ? AND revoked_at IS NULL`)
    .run(deviceId);
  if (Number(changes) === 0) throw new DeviceNotFound(deviceId);
}
