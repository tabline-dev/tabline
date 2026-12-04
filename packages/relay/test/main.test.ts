import { describe, expect, it } from 'vitest';
import { relayOptionsOf } from '../src/relay-options.ts';

const secret = 'a'.repeat(32);

describe('relay settings from the environment', () => {
  it('refuses an enrollment secret shorter than 32 characters', () => {
    expect(() =>
      relayOptionsOf({ RELAY_ENROLL_SECRET: 'a'.repeat(31), RELAY_PUBLIC_HOST: 'tracker.example' }),
    ).toThrow(/at least 32 characters/);
  });

  it('uses the defaults for port, address and state folder', () => {
    expect(
      relayOptionsOf({ RELAY_ENROLL_SECRET: secret, RELAY_PUBLIC_HOST: 'tracker.example' }),
    ).toEqual({
      host: '127.0.0.1',
      port: 4600,
      stateDir: '/var/lib/tracker-relay',
      enrollSecret: secret,
      publicHost: 'tracker.example',
    });
  });

  it('takes port, address and state folder from the environment', () => {
    expect(
      relayOptionsOf({
        RELAY_PORT: '4700',
        RELAY_HOST: '0.0.0.0',
        RELAY_STATE_DIR: '/tmp/relay',
        RELAY_ENROLL_SECRET: secret,
        RELAY_PUBLIC_HOST: 'tracker.example',
      }),
    ).toMatchObject({ host: '0.0.0.0', port: 4700, stateDir: '/tmp/relay' });
  });

  it('refuses to start without an enrollment secret or a public host name', () => {
    expect(() => relayOptionsOf({ RELAY_PUBLIC_HOST: 'tracker.example' })).toThrow(
      /RELAY_ENROLL_SECRET/,
    );
    expect(() => relayOptionsOf({ RELAY_ENROLL_SECRET: secret })).toThrow(/RELAY_PUBLIC_HOST/);
  });

  it('refuses a port that is not a number', () => {
    expect(() =>
      relayOptionsOf({
        RELAY_PORT: 'http',
        RELAY_ENROLL_SECRET: secret,
        RELAY_PUBLIC_HOST: 'tracker.example',
      }),
    ).toThrow(/RELAY_PORT/);
  });
});
