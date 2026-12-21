import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { offerSessionFile, pauseSession, recordSessionFileChange } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { inDatabase, sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

function sessionThatWrote(...names: readonly string[]): Sandbox {
  const sandbox = createSandbox();
  sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
  for (const name of names) {
    const path = join(sandbox.project, name);
    writeFileSync(path, 'x');
    inDatabase(sandbox, (db) => recordSessionFileChange(db, 's1', path));
  }
  return sandbox;
}

function stopSaying(sandbox: Sandbox, message: string, stopHookActive = false): string {
  const result = sendHook(sandbox, 'stop', 'stop', 's1', {
    overrides: { last_assistant_message: message, stop_hook_active: stopHookActive },
  });
  expect(result.status).toBe(0);
  return result.stdout;
}

describe('the reminder to share a file named in the closing reply', () => {
  it('holds the session once and names the command for the file', () => {
    const sandbox = sessionThatWrote('answer.md');
    const path = join(sandbox.project, 'answer.md');
    const held: unknown = JSON.parse(stopSaying(sandbox, `The reply is ready: \`${path}\``));
    expect(held).toMatchObject({ decision: 'block' });
    expect(JSON.stringify(held)).toContain(`tabline share ${path} `);
    expect(stopSaying(sandbox, `The reply is ready: \`${path}\``)).toBe('');
  });

  it('keeps the session working with its reply until the held turn ends', () => {
    const sandbox = sessionThatWrote('answer.md');
    stopSaying(sandbox, 'See answer.md.');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'working',
      lastMessage: 'See answer.md.',
    });
    expect(stopSaying(sandbox, 'Shared.', true)).toBe('');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'done',
      lastMessage: 'See answer.md.',
    });
  });

  it.each([
    ['source code', 'login.ts', 'Fixed login.ts'],
    ['a file the reply does not name', 'answer.md', 'All tests pass'],
    ['a longer name that contains it', 'answer.md', 'See my-answer.md and answer.md.bak'],
  ])('lets the session stop for %s', (_case, name, message) => {
    const sandbox = sessionThatWrote(name);
    expect(stopSaying(sandbox, message)).toBe('');
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('lets the session stop when the file is already shared', () => {
    const sandbox = sessionThatWrote('answer.md');
    inDatabase(sandbox, (db) =>
      offerSessionFile(db, 's1', join(sandbox.project, 'answer.md'), 'Answer'),
    );
    expect(stopSaying(sandbox, 'See answer.md')).toBe('');
  });

  it('lets a paused session stop', () => {
    const sandbox = sessionThatWrote('answer.md');
    inDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    expect(stopSaying(sandbox, 'See answer.md')).toBe('');
  });

  it('lets the session stop when the named file no longer exists', () => {
    const sandbox = sessionThatWrote();
    inDatabase(sandbox, (db) =>
      recordSessionFileChange(db, 's1', join(sandbox.project, 'gone.md')),
    );
    expect(stopSaying(sandbox, 'Removed gone.md')).toBe('');
  });
});
