import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGitRepo, createSandbox, type Sandbox } from './sandbox.ts';

function startSession(sandbox: Sandbox, sessionId: string): NodeJS.ProcessEnv {
  sandbox.run(['hook', 'session-start'], {
    stdin: JSON.stringify({
      session_id: sessionId,
      cwd: sandbox.project,
      hook_event_name: 'SessionStart',
      source: 'startup',
    }),
  });
  return { TABLINE_SESSION_ID: sessionId };
}

describe('tabline card', () => {
  it('creates a card for the current project outside a session', () => {
    const sandbox = createSandbox();
    const created = sandbox.run([
      'card',
      'new',
      'Fix login',
      '--item',
      'Reproduce',
      '--item',
      'Patch',
    ]);
    expect(created).toMatchObject({ status: 0, stdout: 'Created card #1: Fix login\n' });
    expect(sandbox.run(['card', 'list']).stdout).toBe('#1  backlog  0/2  Fix login  (project)\n');
  });

  it('attaches a card created inside a session to that session', () => {
    const sandbox = createSandbox();
    const env = startSession(sandbox, 'session-a');
    sandbox.run(['card', 'new', 'Ship it', '--item', 'Build'], { env });
    expect(sandbox.run(['card', 'show'], { env }).stdout).toContain(
      'Tracker card #1: Ship it [in_progress]',
    );
  });

  it('lists only the current project unless --all is given', () => {
    const sandbox = createSandbox();
    const other = createGitRepo(join(sandbox.root, 'other'));
    sandbox.run(['card', 'new', 'Here']);
    sandbox.run(['card', 'new', 'There'], { cwd: other });
    expect(sandbox.run(['card', 'list']).stdout).not.toContain('There');
    expect(sandbox.run(['card', 'list', '--all']).stdout).toContain('There');
  });

  it('says there are no cards in an empty project', () => {
    expect(createSandbox().run(['card', 'list']).stdout).toBe('No cards.\n');
  });

  it('takes an existing card into the session and prints its plan', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login', '--item', 'Reproduce']);
    const env = startSession(sandbox, 'session-a');
    const taken = sandbox.run(['card', 'take', '1'], { env });
    expect(taken.status).toBe(0);
    expect(taken.stdout).toContain('[ ] 1. Reproduce');
    expect(sandbox.run(['card', 'show'], { env }).stdout).toContain('[in_progress]');
  });

  it('marks a card done', () => {
    const sandbox = createSandbox();
    sandbox.run(['card', 'new', 'Fix login']);
    expect(sandbox.run(['card', 'done', '1']).stdout).toBe('Card #1 is done\n');
    expect(sandbox.run(['card', 'list']).stdout).toContain('done');
  });

  it('fails with exit code 1 for a card that does not exist', () => {
    expect(createSandbox().run(['card', 'show', '42'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #42 does not exist\n',
    });
  });

  it('asks for a card id outside a session', () => {
    const result = createSandbox().run(['card', 'show']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('not a tracked Claude Code session');
  });

  it('prints usage for an unknown command', () => {
    const result = createSandbox().run(['card', 'fly']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('tabline card new');
  });
});
