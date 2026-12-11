import { beforeEach, describe, expect, it, vi } from 'vitest';

async function freshTokenModule() {
  vi.resetModules();
  return await import('../src/api/token.ts');
}

describe('the token of a paired device', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('is kept where the board token is kept and used from then on', async () => {
    const token = await freshTokenModule();
    expect(token.signInState()).toBe('signed-out');
    token.adoptToken('device-token');
    expect(window.localStorage.getItem(token.storageKey)).toBe('device-token');
    expect(token.currentToken()).toBe('device-token');
    expect(token.signInState()).toBe('signed-in');
  });

  it('tells that the device is no longer paired when the board says so', async () => {
    const token = await freshTokenModule();
    token.adoptToken('device-token');
    token.rejectToken('device-token', 'device-not-paired');
    expect(window.localStorage.getItem(token.storageKey)).toBeNull();
    expect(token.signInState()).toBe('unpaired');
  });

  it('stays merely signed out when a token is rejected for another reason', async () => {
    const token = await freshTokenModule();
    token.adoptToken('board-token');
    token.rejectToken('board-token');
    expect(token.signInState()).toBe('signed-out');
  });
});

describe('a paired device signing out', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('forgets its token and tells that the device is no longer paired', async () => {
    const token = await freshTokenModule();
    token.adoptToken('device-token');
    token.forgetDevice();
    expect(window.localStorage.getItem(token.storageKey)).toBeNull();
    expect(token.currentToken()).toBe('');
    expect(token.signInState()).toBe('unpaired');
  });
});
