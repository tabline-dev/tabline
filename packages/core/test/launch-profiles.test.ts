import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { LaunchProfileNameTaken, LaunchProfileNotFound, SessionNotFound } from '../src/errors.ts';
import {
  createLaunchProfile,
  deleteLaunchProfile,
  getLaunchProfile,
  launchProfileNamed,
  launchProfileOfSession,
  listLaunchProfiles,
  recordLaunchedProfile,
  sessionCountOfLaunchProfile,
  sessionLaunchProfileId,
  setSessionLaunchProfile,
  updateLaunchProfile,
} from '../src/launch-profiles.ts';
import { ensureProject } from '../src/projects.ts';
import { recordSession } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

const nomina = {
  name: 'Nomina',
  command: 'claude-nomina',
  environment: { TELEGRAM_STATE_DIR: '/home/ada/.tg', API_TOKEN: 'tok-1' },
  args: ['--channels', 'plugin:telegram@official'],
};

function withSession(): DatabaseSync {
  const db = tempDatabase();
  recordSession(db, {
    id: sessionId,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  return db;
}

describe('launch profiles', () => {
  it('stores a profile with its command, environment and arguments', () => {
    const db = withSession();
    const created = createLaunchProfile(db, nomina);
    expect(created).toMatchObject({ ...nomina, id: expect.any(Number) as number });
    expect(getLaunchProfile(db, created.id)).toEqual(created);
    expect(launchProfileNamed(db, 'Nomina')).toEqual(created);
    expect(listLaunchProfiles(db)).toEqual([created]);
  });

  it('lists profiles by name', () => {
    const db = withSession();
    createLaunchProfile(db, { ...nomina, name: 'work' });
    createLaunchProfile(db, { ...nomina, name: 'Issue' });
    expect(listLaunchProfiles(db).map((profile) => profile.name)).toEqual(['Issue', 'work']);
  });

  it('refuses a second profile with the same name in any letter case', () => {
    const db = withSession();
    createLaunchProfile(db, nomina);
    expect(() => createLaunchProfile(db, { ...nomina, name: 'nomina' })).toThrow(
      LaunchProfileNameTaken,
    );
    const other = createLaunchProfile(db, { ...nomina, name: 'Issue' });
    expect(() => updateLaunchProfile(db, other.id, { ...nomina, name: 'NOMINA' })).toThrow(
      'A launch profile named NOMINA already exists',
    );
  });

  it('changes every field of a profile', () => {
    const db = withSession();
    const created = createLaunchProfile(db, nomina);
    const changed = updateLaunchProfile(db, created.id, {
      name: 'Issue',
      command: '/home/ada/.local/bin/claude-issue',
      environment: {},
      args: [],
    });
    expect(changed).toEqual({
      id: created.id,
      name: 'Issue',
      command: '/home/ada/.local/bin/claude-issue',
      environment: {},
      args: [],
      createdAt: created.createdAt,
    });
  });

  it('says which profile it does not know', () => {
    const db = withSession();
    expect(() => getLaunchProfile(db, 9)).toThrow(LaunchProfileNotFound);
    expect(() => launchProfileNamed(db, 'Ghost')).toThrow('No launch profile named Ghost');
    expect(() => updateLaunchProfile(db, 9, nomina)).toThrow(LaunchProfileNotFound);
    expect(() => {
      deleteLaunchProfile(db, 9);
    }).toThrow(LaunchProfileNotFound);
  });
});

describe('the launch profile of a session', () => {
  it('is Default until the session chooses one', () => {
    const db = withSession();
    expect(sessionLaunchProfileId(db, sessionId)).toBeNull();
    expect(launchProfileOfSession(db, sessionId)).toBeNull();
    const profile = createLaunchProfile(db, nomina);
    setSessionLaunchProfile(db, sessionId, profile.id);
    expect(sessionLaunchProfileId(db, sessionId)).toBe(profile.id);
    expect(launchProfileOfSession(db, sessionId)).toEqual(profile);
    setSessionLaunchProfile(db, sessionId, null);
    expect(sessionLaunchProfileId(db, sessionId)).toBeNull();
  });

  it('refuses a profile or a session it does not know', () => {
    const db = withSession();
    expect(() => {
      setSessionLaunchProfile(db, sessionId, 9);
    }).toThrow(LaunchProfileNotFound);
    expect(() => {
      setSessionLaunchProfile(db, 'missing', null);
    }).toThrow(SessionNotFound);
    expect(() => sessionLaunchProfileId(db, 'missing')).toThrow(SessionNotFound);
    expect(launchProfileOfSession(db, 'missing')).toBeNull();
  });

  it('records the profile a launch carried only while the profile still exists', () => {
    const db = withSession();
    recordLaunchedProfile(db, sessionId, 9);
    expect(sessionLaunchProfileId(db, sessionId)).toBeNull();
    const profile = createLaunchProfile(db, nomina);
    recordLaunchedProfile(db, sessionId, profile.id);
    expect(sessionLaunchProfileId(db, sessionId)).toBe(profile.id);
  });

  it('falls back to Default for the sessions of a deleted profile', () => {
    const db = withSession();
    const profile = createLaunchProfile(db, nomina);
    setSessionLaunchProfile(db, sessionId, profile.id);
    expect(sessionCountOfLaunchProfile(db, profile.id)).toBe(1);
    deleteLaunchProfile(db, profile.id);
    expect(listLaunchProfiles(db)).toEqual([]);
    expect(sessionLaunchProfileId(db, sessionId)).toBeNull();
  });
});
