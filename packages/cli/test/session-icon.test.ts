import { describe, expect, it } from 'vitest';
import { sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const inSession = { env: { TABLINE_SESSION_ID: 's1' } };

function trackedSession(): Sandbox {
  const sandbox = createSandbox();
  sandbox.run(['card', 'new', 'Fix login']);
  sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
    env: { TABLINE_CARD_ID: '1' },
  });
  return sandbox;
}

describe('tabline session icon', () => {
  it('gives the session it runs in the emoji', () => {
    const sandbox = trackedSession();
    const result = sandbox.run(['session', 'icon', '🧪'], inSession);
    expect(result).toMatchObject({ status: 0, stderr: '', stdout: 'Session s1 icon: 🧪\n' });
    expect(sessionIn(sandbox, 's1').icon).toBe('🧪');
  });

  it('removes the icon when given none', () => {
    const sandbox = trackedSession();
    sandbox.run(['session', 'icon', '🧪'], inSession);
    const result = sandbox.run(['session', 'icon', 'none'], inSession);
    expect(result).toMatchObject({ status: 0, stdout: 'Session s1 has no icon\n' });
    expect(sessionIn(sandbox, 's1').icon).toBeNull();
  });

  it('refuses anything but a single emoji and keeps the icon', () => {
    const sandbox = trackedSession();
    sandbox.run(['session', 'icon', '🧪'], inSession);
    const result = sandbox.run(['session', 'icon', 'ab'], inSession);
    expect(result).toMatchObject({
      status: 1,
      stderr: 'tabline: A session icon must be a single emoji or an uploaded photo\n',
    });
    expect(sessionIn(sandbox, 's1').icon).toBe('🧪');
  });

  it('shows its usage when no icon is given', () => {
    const sandbox = trackedSession();
    const result = sandbox.run(['session', 'icon'], inSession);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('tabline session icon <emoji|none>');
  });

  it('refuses outside a tracked session', () => {
    const sandbox = trackedSession();
    const result = sandbox.run(['session', 'icon', '🧪']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('TABLINE_SESSION_ID is not set');
  });
});
