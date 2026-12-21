import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createCard } from '../src/cards.ts';
import {
  devicePermissionsOf,
  fullAccess,
  liveSessionIdsOfCard,
  liveSessionsOfDevice,
  reachOfDevice,
  setDevicePermissions,
} from '../src/device-permissions.ts';
import { addDevice, listDevices } from '../src/devices.ts';
import { DeviceNotFound, SessionNotFound } from '../src/errors.ts';
import { folderContains } from '../src/paths.ts';
import { ensureProject } from '../src/projects.ts';
import { recordSession, setSessionState } from '../src/sessions.ts';
import type { DevicePermissions } from '../src/types.ts';
import { tempDatabase } from './temp-database.ts';

const limitedToOwn: DevicePermissions = {
  access: 'limited',
  sees: 'own',
  selectedSessionIds: [],
  canCreateSessions: true,
  allowedFolders: ['/work/app'],
  sessionLimit: 2,
};

function pairedDevice(db: DatabaseSync, name = 'Phone'): number {
  return addDevice(db, { name, tokenHash: name.padEnd(64, 'x') }).id;
}

function sessionOnCard(db: DatabaseSync, id: string, cardId: number | null): void {
  recordSession(db, {
    id,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
  });
}

function cardOf(db: DatabaseSync, createdByDevice?: number): number {
  return createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Task',
    createdBy: 'user',
    ...(createdByDevice === undefined ? {} : { createdByDevice }),
  }).id;
}

function tempRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-folders-')));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

describe('device permissions', () => {
  it('gives a newly paired device full access', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    expect(devicePermissionsOf(db, deviceId)).toEqual(fullAccess);
    expect(listDevices(db)[0]?.permissions).toEqual(fullAccess);
  });

  it('pairs a device with the profile chosen for it', () => {
    const db = tempDatabase();
    const device = addDevice(db, {
      name: 'Phone',
      tokenHash: 'a'.repeat(64),
      permissions: limitedToOwn,
    });
    expect(device.permissions).toEqual(limitedToOwn);
  });

  it('stores a limited profile with its folders and chosen sessions, replacing the old lists', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    sessionOnCard(db, 's1', null);
    sessionOnCard(db, 's2', null);
    setDevicePermissions(db, deviceId, {
      ...limitedToOwn,
      sees: 'selected',
      selectedSessionIds: ['s1', 's2'],
      allowedFolders: ['/a', '/b'],
    });
    const saved = setDevicePermissions(db, deviceId, {
      ...limitedToOwn,
      sees: 'selected',
      selectedSessionIds: ['s2'],
      allowedFolders: ['/b'],
      sessionLimit: null,
    });
    expect(saved).toEqual({
      ...limitedToOwn,
      sees: 'selected',
      selectedSessionIds: ['s2'],
      allowedFolders: ['/b'],
      sessionLimit: null,
    });
    expect(devicePermissionsOf(db, deviceId)).toEqual(saved);
  });

  it('refuses a profile for an unknown device or an unknown session', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    expect(() => setDevicePermissions(db, 999, limitedToOwn)).toThrow(DeviceNotFound);
    expect(() =>
      setDevicePermissions(db, deviceId, {
        ...limitedToOwn,
        sees: 'selected',
        selectedSessionIds: ['missing'],
      }),
    ).toThrow(SessionNotFound);
    expect(devicePermissionsOf(db, deviceId)).toEqual(fullAccess);
  });

  it('forgets the chosen sessions and folders when the device goes back to full access', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    sessionOnCard(db, 's1', null);
    setDevicePermissions(db, deviceId, {
      ...limitedToOwn,
      sees: 'selected',
      selectedSessionIds: ['s1'],
    });
    expect(setDevicePermissions(db, deviceId, fullAccess)).toEqual(fullAccess);
  });
});

describe('what a limited device reaches', () => {
  it('reaches the cards it created and the sessions that start on them', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    const own = cardOf(db, deviceId);
    const others = cardOf(db);
    sessionOnCard(db, 'mine', own);
    sessionOnCard(db, 'theirs', others);
    sessionOnCard(db, 'loose', null);
    const reach = reachOfDevice(db, deviceId, limitedToOwn);
    expect([...reach.cardIds]).toEqual([own]);
    expect([...reach.sessionIds]).toEqual(['mine']);
  });

  it('reaches exactly the chosen sessions and their cards, never the other sessions on those cards', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    const chosenCard = cardOf(db);
    sessionOnCard(db, 'chosen', chosenCard);
    sessionOnCard(db, 'cleared', chosenCard);
    sessionOnCard(db, 'other', cardOf(db));
    const selected = setDevicePermissions(db, deviceId, {
      ...limitedToOwn,
      sees: 'selected',
      selectedSessionIds: ['chosen'],
    });
    const reach = reachOfDevice(db, deviceId, selected);
    expect([...reach.cardIds]).toEqual([chosenCard]);
    expect([...reach.sessionIds]).toEqual(['chosen']);
    const own = reachOfDevice(db, deviceId, { ...selected, sees: 'own' });
    expect(own.sessionIds.size).toBe(0);
  });

  it('lists the live sessions on a card', () => {
    const db = tempDatabase();
    const cardId = cardOf(db);
    sessionOnCard(db, 'a', cardId);
    sessionOnCard(db, 'b', cardId);
    setSessionState(db, 'b', 'ended');
    expect(liveSessionIdsOfCard(db, cardId)).toEqual(['a']);
  });

  it('counts the live sessions a device created, not the ended ones or anyone else', () => {
    const db = tempDatabase();
    const deviceId = pairedDevice(db);
    const other = pairedDevice(db, 'Tablet');
    const own = cardOf(db, deviceId);
    sessionOnCard(db, 'one', own);
    sessionOnCard(db, 'two', own);
    sessionOnCard(db, 'theirs', cardOf(db, other));
    expect(liveSessionsOfDevice(db, deviceId).map((live) => live.sessionId)).toEqual([
      'one',
      'two',
    ]);
    setSessionState(db, 'two', 'ended');
    expect(liveSessionsOfDevice(db, deviceId)).toEqual([{ sessionId: 'one', tmuxTarget: null }]);
  });
});

describe('a folder containing a path', () => {
  it('contains itself and folders inside it', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'work', 'app'), { recursive: true });
    expect(folderContains(join(root, 'work'), join(root, 'work'))).toBe(true);
    expect(folderContains(join(root, 'work'), join(root, 'work', 'app'))).toBe(true);
  });

  it('does not contain a sibling that only shares its name as a prefix', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'work'));
    mkdirSync(join(root, 'work2'));
    expect(folderContains(join(root, 'work'), join(root, 'work2'))).toBe(false);
  });

  it('sees through dot-dot segments', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'work'));
    mkdirSync(join(root, 'secret'));
    expect(folderContains(join(root, 'work'), `${join(root, 'work')}/../secret`)).toBe(false);
  });

  it('follows a symlink that leads outside the folder', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'work'));
    mkdirSync(join(root, 'secret'));
    symlinkSync(join(root, 'secret'), join(root, 'work', 'door'));
    expect(folderContains(join(root, 'work'), join(root, 'work', 'door'))).toBe(false);
  });

  it('accepts a symlinked allowed folder by where it leads', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'real', 'app'), { recursive: true });
    symlinkSync(join(root, 'real'), join(root, 'alias'));
    expect(folderContains(join(root, 'alias'), join(root, 'real', 'app'))).toBe(true);
  });

  it('contains nothing that does not exist', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'work'));
    expect(folderContains(join(root, 'work'), join(root, 'work', 'missing'))).toBe(false);
    expect(folderContains(join(root, 'gone'), join(root, 'gone'))).toBe(false);
  });
});
