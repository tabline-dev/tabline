import { describe, expect, it } from 'vitest';
import { hashOfView, remotePanelFromHash, viewFromHash } from '../src/workbench/view.ts';

describe('viewFromHash', () => {
  it('reads the dashboard, remote, settings and profile views from the address', () => {
    expect(viewFromHash('#dashboard')).toBe('dashboard');
    expect(viewFromHash('#remote')).toBe('remote');
    expect(viewFromHash('#settings')).toBe('settings');
    expect(viewFromHash('#profile')).toBe('profile');
  });

  it('reads the remote view from an address that names one of its panels', () => {
    expect(viewFromHash('#remote/telegram')).toBe('remote');
    expect(viewFromHash('#remote/server')).toBe('remote');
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
});

describe('remotePanelFromHash', () => {
  it('names the remote panel the address points to', () => {
    expect(remotePanelFromHash('#remote/access')).toBe('access');
    expect(remotePanelFromHash('#remote/server')).toBe('server');
    expect(remotePanelFromHash('#remote/telegram')).toBe('telegram');
  });

  it.each(['#remote', '#remote/', '#remote/elsewhere', '#settings', ''])(
    'names no panel for %j',
    (hash) => {
      expect(remotePanelFromHash(hash)).toBeNull();
    },
  );
});
