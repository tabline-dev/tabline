import type { DatabaseSync } from 'node:sqlite';
import {
  AttachmentNotFound,
  AttachmentNotPending,
  CardNotFound,
  type DeviceReach,
  deviceAuthor,
  devicePermissionsOf,
  folderContains,
  fullAccess,
  getAttachment,
  getCard,
  getSession,
  getSessionFile,
  liveSessionIdsOfCard,
  reachOfDevice,
  SessionFileNotFound,
  SessionNotFound,
  sessionCreatedByDevice,
  userAuthor,
} from '@tracker/core';
import type {
  CardSummary,
  CardView,
  DevicePermissions,
  Project,
  Session,
} from '@tracker/core/types';
import type { Requester } from './guard.ts';
import { HttpError } from './http-json.ts';

export type Reach =
  | { readonly kind: 'everything'; readonly deviceId: number | null }
  | ({
      readonly kind: 'limited';
      readonly deviceId: number;
      readonly permissions: DevicePermissions;
    } & DeviceReach);

export type LimitedReach = Extract<Reach, { kind: 'limited' }>;

export type ReachAccess =
  | 'full-access'
  | 'signed-in'
  | 'filtered-by-reach'
  | 'starts-sessions'
  | { readonly session: number }
  | { readonly ownSession: number }
  | { readonly card: number }
  | { readonly cardWrite: number }
  | { readonly attachment: number }
  | { readonly sessionFile: number };

export const everything: Reach = { kind: 'everything', deviceId: null };

export const notForThisDevice = 'This device has no access to that';
export const cannotStartSessions = 'This device cannot start sessions';
export const cardShared =
  'Another session works on this card, so this device may only read it until that session ends';
export const notItsSession = 'This device may change that only on the sessions it started';

export function authorOfReach(reach: Reach): string {
  return reach.deviceId === null ? userAuthor : deviceAuthor(reach.deviceId);
}

function signedView(reach: Reach, view: CardView): CardView {
  return reach.deviceId === null ? view : { ...view, viewedBy: authorOfReach(reach) };
}

export function reachOfRequester(db: DatabaseSync, requester: Requester): Reach {
  if (requester.kind !== 'remote' || requester.deviceId === null) return everything;
  return reachOfDeviceId(db, requester.deviceId);
}

export function reachOfDeviceId(db: DatabaseSync, deviceId: number): Reach {
  const permissions = devicePermissionsOf(db, deviceId);
  if (permissions.access === 'full') return { kind: 'everything', deviceId };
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
    requireSession(reach, params[access.session] ?? '');
    return;
  }
  if ('ownSession' in access) {
    const sessionId = params[access.ownSession] ?? '';
    requireSession(reach, sessionId);
    if (!sessionCreatedByDevice(db, sessionId, reach.deviceId)) {
      throw new HttpError(403, notItsSession, 'not-its-session');
    }
    return;
  }
  if ('card' in access) {
    requireCard(reach, Number(params[access.card]));
    return;
  }
  if ('cardWrite' in access) {
    const cardId = Number(params[access.cardWrite]);
    requireCard(reach, cardId);
    if (liveSessionIdsOfCard(db, cardId).some((sessionId) => !reach.sessionIds.has(sessionId))) {
      throw new HttpError(403, cardShared, 'card-shared');
    }
    return;
  }
  if ('sessionFile' in access) {
    const fileId = Number(params[access.sessionFile]);
    if (!reach.sessionIds.has(getSessionFile(db, fileId).sessionId)) {
      throw new SessionFileNotFound(fileId);
    }
    return;
  }
  const attachmentId = Number(params[access.attachment]);
  if (!reach.cardIds.has(getAttachment(db, attachmentId).cardId)) {
    throw new AttachmentNotFound(attachmentId);
  }
}

function requireSession(reach: LimitedReach, sessionId: string): void {
  if (!reach.sessionIds.has(sessionId)) throw new SessionNotFound(sessionId);
}

function requireCard(reach: LimitedReach, cardId: number): void {
  if (!reach.cardIds.has(cardId)) throw new CardNotFound(cardId);
}

export function requireSeenSession(reach: Reach, sessionId: string): void {
  if (reach.kind === 'limited') requireSession(reach, sessionId);
}

export function requireAttachmentsWithinReach(
  db: DatabaseSync,
  reach: Reach,
  cardId: number,
  attachmentIds: readonly number[],
): void {
  if (reach.kind === 'everything') return;
  for (const attachmentId of attachmentIds) {
    let attachedTo: number;
    try {
      attachedTo = getAttachment(db, attachmentId).cardId;
    } catch (error) {
      if (error instanceof AttachmentNotFound) continue;
      throw error;
    }
    if (!reach.cardIds.has(attachedTo)) {
      throw new AttachmentNotPending(cardId, attachmentId, 'unknown');
    }
  }
}

export function cardViewWithinReach(reach: Reach, view: CardView): CardView {
  if (reach.kind === 'everything') return signedView(reach, view);
  const question =
    view.question !== null && reach.sessionIds.has(view.question.sessionId) ? view.question : null;
  const liveSessionOutOfReach = view.sessions.some(
    (session) => session.state !== 'ended' && !reach.sessionIds.has(session.id),
  );
  return {
    ...signedView(reach, view),
    sessions: view.sessions.filter((session) => reach.sessionIds.has(session.id)),
    question,
    pastQuestions: view.pastQuestions.filter((asked) => reach.sessionIds.has(asked.sessionId)),
    ...(liveSessionOutOfReach ? { liveSessionOutOfReach: true } : {}),
  };
}

function seenOrNull(reach: LimitedReach, session: Session | null): Session | null {
  return session !== null && reach.sessionIds.has(session.id) ? session : null;
}

export function cardSummaryWithinReach(reach: Reach, summary: CardSummary): CardSummary {
  if (reach.kind === 'everything') return summary;
  return {
    ...summary,
    latestSession: seenOrNull(reach, summary.latestSession),
    currentSession: seenOrNull(reach, summary.currentSession),
  };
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
