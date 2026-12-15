import type { DevicePermissions } from '@tracker/core/types';
import { createContext, useContext } from 'react';
import { shownPathOf } from './session-tree.ts';
import type { ViewName } from './view.ts';

export const fullAccess: DevicePermissions = {
  access: 'full',
  sees: 'own',
  selectedSessionIds: [],
  canCreateSessions: true,
  allowedFolders: [],
  sessionLimit: null,
};

export const allViews: readonly ViewName[] = ['sessions', 'remote', 'settings', 'profile'];

const limitedViews: readonly ViewName[] = ['sessions'];

export const DeviceAccessContext = createContext<DevicePermissions | null>(null);
export const OpensFilesContext = createContext(false);

export function useDevicePermissions(): DevicePermissions | null {
  return useContext(DeviceAccessContext);
}

export function viewsAllowedBy(permissions: DevicePermissions | null): readonly ViewName[] {
  return permissions === null || permissions.access === 'full' ? allViews : limitedViews;
}

function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

function startingOf(permissions: DevicePermissions, home: string | null): string {
  if (!permissions.canCreateSessions) return 'cannot start sessions';
  const folders =
    permissions.allowedFolders.length === 0
      ? 'any folder'
      : permissions.allowedFolders.map((folder) => shownPathOf(folder, home)).join(', ');
  const limit = permissions.sessionLimit;
  return limit === null
    ? `starts sessions in ${folders}`
    : `up to ${plural(limit, 'session')} in ${folders}`;
}

export function permissionSummaryOf(permissions: DevicePermissions, home: string | null): string {
  if (permissions.access === 'full') return 'Full access';
  const seen =
    permissions.sees === 'own'
      ? 'own sessions'
      : plural(permissions.selectedSessionIds.length, 'chosen session');
  return ['Limited', seen, startingOf(permissions, home)].join(' · ');
}

export function newSessionFoldersOf(
  permissions: DevicePermissions | null,
  suggestions: readonly string[],
): readonly string[] {
  if (permissions === null || permissions.access === 'full') return suggestions;
  return permissions.allowedFolders.length === 0 ? suggestions : permissions.allowedFolders;
}

function isInside(path: string, folder: string): boolean {
  const trimmed = folder.endsWith('/') ? folder.slice(0, -1) : folder;
  return path === trimmed || path.startsWith(`${trimmed}/`);
}

export function newSessionDefaultFolderOf(
  permissions: DevicePermissions | null,
  defaultFolder: string,
): string {
  const allowed = newSessionFoldersOf(permissions, []);
  if (allowed.length === 0 || allowed.some((folder) => isInside(defaultFolder, folder))) {
    return defaultFolder;
  }
  return allowed[0] ?? defaultFolder;
}
