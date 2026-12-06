import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseHookInput } from '../src/hooks/hook-input.ts';
import { fixtureDir, fixtureNames, sendHook } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

describe('recorded hook payloads', () => {
  it.each(fixtureNames())('%s parses', (file) => {
    expect(parseHookInput(readFileSync(join(fixtureDir, file), 'utf8')).sessionId).not.toBe('');
  });
});

describe('the plugin hooks', () => {
  const pluginHooks = fileURLToPath(new URL('../../../plugin/hooks/hooks.json', import.meta.url));

  it('does not run trk when a subagent stops', () => {
    const config = JSON.parse(readFileSync(pluginHooks, 'utf8')) as { hooks: object };
    expect(Object.keys(config.hooks)).not.toContain('SubagentStop');
  });

  it.each([
    ['PreToolUse', 'trk hook pre-tool-use'],
    ['PostToolUse', 'trk hook post-tool-use'],
    ['PostToolUseFailure', 'trk hook post-tool-use-failure'],
    ['PermissionDenied', 'trk hook permission-denied'],
    ['Interrupt', 'trk hook interrupt'],
    ['Notification', 'trk hook notification'],
    ['Stop', 'trk hook stop'],
  ])('runs trk on every %s', (hookEventName, command) => {
    const config: unknown = JSON.parse(readFileSync(pluginHooks, 'utf8'));
    expect(config).toMatchObject({
      hooks: {
        [hookEventName]: expect.arrayContaining([
          expect.objectContaining({
            hooks: [expect.objectContaining({ type: 'command', command })],
          }),
        ]) as unknown,
      },
    });
  });
});

describe('hook failures', () => {
  it('never fails the session on a broken payload and logs the error', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['hook', 'session-start'], { stdin: 'not json' });
    expect(result).toMatchObject({ status: 0, stdout: '' });
    expect(readFileSync(join(sandbox.home, 'errors.log'), 'utf8')).toContain('session-start');
  });

  it('logs and ignores an unknown event', () => {
    const sandbox = createSandbox();
    const result = sendHook(sandbox, 'teleport', 'stop', 's1');
    expect(result.status).toBe(0);
    expect(readFileSync(join(sandbox.home, 'errors.log'), 'utf8')).toContain(
      'Unknown hook event: teleport',
    );
  });
});
