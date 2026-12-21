import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { databasePath, openDatabase, schemaVersion } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { UsageError } from '../src/errors.ts';
import { createSandbox } from './sandbox.ts';

function sandboxWithBrokenHome() {
  const sandbox = createSandbox();
  const blocker = join(sandbox.root, 'blocker');
  writeFileSync(blocker, 'a file where a folder should be');
  return { sandbox, env: { TABLINE_HOME: join(blocker, 'home') } };
}

describe('tabline errors', () => {
  it('prints an unexpected failure as one line and exits with 2', () => {
    const { sandbox, env } = sandboxWithBrokenHome();
    const result = sandbox.run(['card', 'list'], { env });
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^tabline: [^\n]+\n$/);
  });

  it('prints the stack of an unexpected failure when TABLINE_DEBUG is 1', () => {
    const { sandbox, env } = sandboxWithBrokenHome();
    const result = sandbox.run(['card', 'list'], { env: { ...env, TABLINE_DEBUG: '1' } });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('\n    at ');
  });

  it('keeps exit code 1 for a usage mistake and prefixes it with tabline', () => {
    const result = createSandbox().run(['card', 'fly']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^tabline: /);
  });

  it('prefixes a domain error with tabline and exits with 1', () => {
    const result = createSandbox().run(['card', 'show', '42']);
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('tabline: Card #42 does not exist\n');
  });

  it('refuses a database a newer tabline upgraded, saying to restart or update tabline', () => {
    const sandbox = createSandbox();
    const db = openDatabase(databasePath(sandbox.home));
    db.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    db.close();
    const result = sandbox.run(['card', 'list']);
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      'tabline: The database is newer than this Tabline; restart tabline board or run tabline update\n',
    );
    const hook = sandbox.run(['hook', 'post-tool-use'], {
      stdin: JSON.stringify({ session_id: 's1', cwd: sandbox.project }),
    });
    expect(hook.status).toBe(0);
    expect(readFileSync(join(sandbox.home, 'errors.log'), 'utf8')).toContain(
      'DatabaseNewerThanThisTabline',
    );
  });

  it('still lets a hook succeed when the tracker home is unusable', () => {
    const { sandbox, env } = sandboxWithBrokenHome();
    const result = sandbox.run(['hook', 'stop'], { env, stdin: '{}' });
    expect(result).toMatchObject({ status: 0, stdout: '', stderr: '' });
  });

  it('names usage errors by their class', () => {
    expect(new UsageError('x').name).toBe('UsageError');
  });
});

describe('tabline help', () => {
  it.each(['help', '--help'])('prints the usage for %s and exits with 0', (argument) => {
    const result = createSandbox().run([argument]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage:');
    expect(result.stdout).toContain('tabline hook <event>');
    expect(result.stderr).toBe('');
  });

  it('prints the usage for a command group that does not exist and exits with 1', () => {
    const result = createSandbox().run(['frobnicate']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage:');
    expect(result.stdout).toBe('');
  });
});
