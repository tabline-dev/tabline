import { describe, expect, it } from 'vitest';
import {
  hashOfView,
  remoteCategoryFromHash,
  settingsCategoryFromHash,
  settingsHashOf,
  viewFromHash,
} from '../src/workbench/view.ts';

describe('viewFromHash', () => {
  it('reads the dashboard, remote, settings and profile views from the address', () => {
    expect(viewFromHash('#dashboard')).toBe('dashboard');
    expect(viewFromHash('#remote')).toBe('remote');
    expect(viewFromHash('#settings')).toBe('settings');
    expect(viewFromHash('#profile')).toBe('profile');
  });

  it('reads the remote view from an address that names one of its categories', () => {
    expect(viewFromHash('#remote/telegram')).toBe('remote');
    expect(viewFromHash('#remote/server')).toBe('remote');
  });

  it('reads the settings view from an address that names one of its categories', () => {
    expect(viewFromHash('#settings/projects')).toBe('settings');
    expect(viewFromHash('#settings/shortcuts')).toBe('settings');
  });

  it.each(['', '#', '#card/4', '#elsewhere', '#Dashboard'])('shows the sessions for %j', (hash) => {
    expect(viewFromHash(hash)).toBe('sessions');
  });
});

describe('hashOfView', () => {
  it('names the dashboard and settings views whatever card is active', () => {
    expect(hashOfView('dashboard', 4)).toBe('#dashboard');
    expect(hashOfView('settings', null)).toBe('#settings');
    expect(hashOfView('remote', 4)).toBe('#remote');
    expect(hashOfView('profile', 4)).toBe('#profile');
  });

  it('names the active card for the sessions view', () => {
    expect(hashOfView('sessions', 4)).toBe('#card/4');
  });

  it('leaves the address bare for the sessions view with no active card', () => {
    expect(hashOfView('sessions', null)).toBe('');
  });

  it('keeps the settings category the address already names', () => {
    expect(hashOfView('settings', 4, '#settings/layout')).toBe('#settings/layout');
    expect(hashOfView('settings', null, '#settings/elsewhere')).toBe('#settings');
    expect(hashOfView('settings', null, '#dashboard')).toBe('#settings');
    expect(hashOfView('dashboard', null, '#settings/layout')).toBe('#dashboard');
  });

  it('keeps the remote category the address already names', () => {
    expect(hashOfView('remote', 4, '#remote/telegram')).toBe('#remote/telegram');
    expect(hashOfView('remote', null, '#remote/elsewhere')).toBe('#remote');
    expect(hashOfView('remote', null, '#settings/layout')).toBe('#remote');
    expect(hashOfView('settings', null, '#remote/server')).toBe('#settings');
  });
});

describe('remoteCategoryFromHash', () => {
  it('names the remote category the address points to', () => {
    expect(remoteCategoryFromHash('#remote/access')).toBe('access');
    expect(remoteCategoryFromHash('#remote/server')).toBe('server');
    expect(remoteCategoryFromHash('#remote/telegram')).toBe('telegram');
  });

  it.each(['#remote', '#remote/', '#remote/elsewhere', '#settings', ''])(
    'names no category for %j',
    (hash) => {
      expect(remoteCategoryFromHash(hash)).toBeNull();
    },
  );
});

describe('settingsCategoryFromHash', () => {
  it('names the settings category the address points to', () => {
    expect(settingsCategoryFromHash('#settings/appearance')).toBe('appearance');
    expect(settingsCategoryFromHash('#settings/states')).toBe('states');
    expect(settingsCategoryFromHash(settingsHashOf('shortcuts'))).toBe('shortcuts');
  });

  it.each(['#settings', '#settings/', '#settings/elsewhere', '#remote/access', ''])(
    'names no category for %j',
    (hash) => {
      expect(settingsCategoryFromHash(hash)).toBeNull();
    },
  );
});
