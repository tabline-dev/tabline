import { describe, expect, it } from 'vitest';
import { hashOfView, viewFromHash } from '../src/workbench/view.ts';

describe('viewFromHash', () => {
  it('reads the dashboard, settings and profile views from the address', () => {
    expect(viewFromHash('#dashboard')).toBe('dashboard');
    expect(viewFromHash('#settings')).toBe('settings');
    expect(viewFromHash('#profile')).toBe('profile');
  });

  it.each(['', '#', '#card/4', '#elsewhere', '#Dashboard'])('shows the sessions for %j', (hash) => {
    expect(viewFromHash(hash)).toBe('sessions');
  });
});

describe('hashOfView', () => {
  it('names the dashboard and settings views whatever card is active', () => {
    expect(hashOfView('dashboard', 4)).toBe('#dashboard');
    expect(hashOfView('settings', null)).toBe('#settings');
    expect(hashOfView('profile', 4)).toBe('#profile');
  });

  it('names the active card for the sessions view', () => {
    expect(hashOfView('sessions', 4)).toBe('#card/4');
  });

  it('leaves the address bare for the sessions view with no active card', () => {
    expect(hashOfView('sessions', null)).toBe('');
  });
});
