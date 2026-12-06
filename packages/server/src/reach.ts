import type { DatabaseSync } from 'node:sqlite';
import {
  AttachmentNotFound,
  CardNotFound,
  type DeviceReach,
  devicePermissionsOf,
  folderContains,
  fullAccess,
  getAttachment,
  getCard,
  getSession,
  reachOfDevice,
  SessionNotFound,
} from '@tracker/core';
import type { DevicePermissions, Project } from '@tracker/core/types';
import type { Requester } from './guard.ts';
import { HttpError } from './http-json.ts';

export type Reach =
  | { readonly kind: 'everything' }
  | ({
      readonly kind: 'limited';
      readonly deviceId: number;
      readonly permissions: DevicePermissions;
    } & DeviceReach);

export type ReachAccess =
  | 'full-access'
  | 'signed-in'
  | 'filtered-by-reach'
  | 'starts-sessions'
  | { readonly session: number }
  | { readonly card: number }
  | { readonly attachment: number };

export const everything: Reach = { kind: 'everything' };

export const notForThisDevice = 'This device has no access to that';
export const cannotStartSessions = 'This device cannot start sessions';

export function reachOfRequester(db: DatabaseSync, requester: Requester): Reach {
  if (requester.kind !== 'remote' || requester.deviceId === null) return everything;
  return reachOfDeviceId(db, requester.deviceId);
}

export function reachOfDeviceId(db: DatabaseSync, deviceId: number): Reach {
  const permissions = devicePermissionsOf(db, deviceId);
  if (permissions.access === 'full') return everything;
  return { kind: 'limited', deviceId, permissions, ...reachOfDevice(db, deviceId, permissions) };
}

export function permissionsOfReach(reach: Reach): DevicePermissions {
  return reach.kind === 'everything' ? fullAccess : reach.permissions;
}

export function seesSession(reach: Reach, sessionId: string): boolean {
  return reach.kind === 'everything' || reach.sessionIds.has(sessionId);
}

export function seesCard(reach: Reach, cardId: number): boolean {
  return reach.kind === 'everything' || reach.cardIds.has(cardId);
}

export function guardReach(
  db: DatabaseSync,
  reach: Reach,
  access: ReachAccess,
  params: readonly string[],
): void {
  if (reach.kind === 'everything') return;
  if (access === 'signed-in' || access === 'filtered-by-reach') return;
  if (access === 'full-access') throw new HttpError(403, notForThisDevice, 'limited-device');
  if (access === 'starts-sessions') {
    requireStartsSessions(reach);
    return;
  }
  if ('session' in access) {
    const sessionId = params[access.session] ?? '';
    if (!reach.sessionIds.has(sessionId)) throw new SessionNotFound(sessionId);
    return;
  }
  if ('card' in access) {
    const cardId = Number(params[access.card]);
    if (!reach.cardIds.has(cardId)) throw new CardNotFound(cardId);
    return;
  }
  const attachmentId = Number(params[access.attachment]);
  if (!reach.cardIds.has(getAttachment(db, attachmentId).cardId)) {
    throw new AttachmentNotFound(attachmentId);
  }
}

export function requireStartsSessions(reach: Reach): void {
  if (reach.kind === 'limited' && !reach.permissions.canCreateSessions) {
    throw new HttpError(403, cannotStartSessions, 'limited-device');
  }
}

export function allowsFolder(reach: Reach, folder: string): boolean {
  if (reach.kind === 'everything') return true;
  const { allowedFolders } = reach.permissions;
  return (
    allowedFolders.length === 0 || allowedFolders.some((allowed) => folderContains(allowed, folder))
  );
}

export function startsSessionsIn(reach: Reach, folder: string): boolean {
  return (
    reach.kind === 'everything' ||
    (reach.permissions.canCreateSessions && allowsFolder(reach, folder))
  );
}

export function requireAllowedFolder(reach: Reach, folder: string): void {
  requireStartsSessions(reach);
  if (allowsFolder(reach, folder)) return;
  const allowed = reach.kind === 'limited' ? reach.permissions.allowedFolders.join(', ') : '';
  throw new HttpError(
    403,
    `This device can start sessions only in ${allowed}`,
    'folder-not-allowed',
  );
}

export function projectsWithinReach(
  db: DatabaseSync,
  reach: Reach,
  projects: readonly Project[],
): Project[] {
  if (reach.kind === 'everything') return [...projects];
  const projectIds = new Set([
    ...[...reach.cardIds].map((cardId) => getCard(db, cardId).projectId),
    ...[...reach.sessionIds].map((sessionId) => getSession(db, sessionId).projectId),
  ]);
  return projects.filter((project) => projectIds.has(project.id));
}
