import type { DevicePermissions } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import {
  fullAccess,
  newSessionDefaultFolderOf,
  newSessionFoldersOf,
  permissionSummaryOf,
  viewsAllowedBy,
} from '../src/workbench/device-access.ts';

const limited: DevicePermissions = {
  access: 'limited',
  sees: 'own',
  selectedSessionIds: [],
  canCreateSessions: true,
  allowedFolders: ['/home/ann/work'],
  sessionLimit: 2,
};

describe('the summary of a device access', () => {
  it('says full access in two words', () => {
    expect(permissionSummaryOf(fullAccess, '/home/ann')).toBe('Full access');
  });

  it('names what a limited device sees, how many sessions it may run and where', () => {
    expect(permissionSummaryOf(limited, '/home/ann')).toBe(
      'Limited · own sessions · up to 2 sessions in ~/work',
    );
  });

  it('counts chosen sessions and says when the device starts none', () => {
    expect(
      permissionSummaryOf(
        {
          ...limited,
          sees: 'selected',
          selectedSessionIds: ['a', 'b'],
          canCreateSessions: false,
        },
        null,
      ),
    ).toBe('Limited · 2 chosen sessions · cannot start sessions');
  });

  it('says any folder when no folder is set', () => {
    expect(permissionSummaryOf({ ...limited, allowedFolders: [], sessionLimit: null }, null)).toBe(
      'Limited · own sessions · starts sessions in any folder',
    );
    expect(permissionSummaryOf({ ...limited, sessionLimit: 1 }, null)).toBe(
      'Limited · own sessions · up to 1 session in /home/ann/work',
    );
  });
});

describe('the views a device may open', () => {
  it('keeps every view for full access or while the access is unknown, and only the dashboard and sessions for a limited device', () => {
    expect(viewsAllowedBy(fullAccess)).toEqual([
      'dashboard',
      'sessions',
      'remote',
      'settings',
      'profile',
    ]);
    expect(viewsAllowedBy(limited)).toEqual(['dashboard', 'sessions']);
    expect(viewsAllowedBy(null)).toEqual([
      'dashboard',
      'sessions',
      'remote',
      'settings',
      'profile',
    ]);
  });
});

describe('the folders a new session may start in', () => {
  it('offers only the allowed folders to a limited device, and the usual suggestions otherwise', () => {
    expect(newSessionFoldersOf(limited, ['/elsewhere'])).toEqual(['/home/ann/work']);
    expect(newSessionFoldersOf({ ...limited, allowedFolders: [] }, ['/elsewhere'])).toEqual([
      '/elsewhere',
    ]);
    expect(newSessionFoldersOf(fullAccess, ['/elsewhere'])).toEqual(['/elsewhere']);
  });
});

describe('the folder a new session starts in by default', () => {
  it('keeps a default inside an allowed folder and otherwise takes the first allowed folder', () => {
    expect(newSessionDefaultFolderOf(limited, '/home/ann/work/app')).toBe('/home/ann/work/app');
    expect(newSessionDefaultFolderOf(limited, '/home/ann/work2')).toBe('/home/ann/work');
    expect(newSessionDefaultFolderOf(fullAccess, '/srv')).toBe('/srv');
  });
});
