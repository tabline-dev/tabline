import { agentsAwaitedBy, pauseSession, SessionNotFound } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { inDatabase, sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

describe('session state hooks', () => {
  it('marks the session as working when the user sends a prompt', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('marks the turn done after a stop and keeps the last assistant message', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'done',
      lastMessage: 'All tests pass',
    });
  });

  it('never cuts a character in half when it shortens the last assistant message', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: {
        last_assistant_message: `${'a'.repeat(498)}😀${'b'.repeat(10)}`,
        stop_hook_active: false,
      },
    });
    const message = sessionIn(sandbox, 's1').lastMessage ?? '';
    expect(message).toBe(`${'a'.repeat(498)}…`);
  });

  it('ends the turn but keeps the earlier reply after a stop that a stop hook caused', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'Noted', stop_hook_active: true },
    });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'done',
      lastMessage: 'All tests pass',
    });
  });

  it('marks the turn done when the user interrupts with Esc', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    sendHook(sandbox, 'interrupt', 'interrupt', 's1', { overrides: { reason: 'stop' } });
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('keeps a paused session paused when its turn is interrupted', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    inDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    sendHook(sandbox, 'interrupt', 'interrupt', 's1', { overrides: { reason: 'stop' } });
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'paused', pauseReason: 'manual' });
  });

  it('keeps a done session done when Claude Code reports it idle, so the reply stays unseen', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'done',
      lastMessage: 'All tests pass',
    });
  });

  it.each([
    ['pre-tool-use', 'pre-tool-use'],
    ['post-tool-use', 'post-tool-use'],
  ])(
    'marks a done session working again on %s while the main agent is silent',
    (event, fixture) => {
      const sandbox = createSandbox();
      sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
      const result = sendHook(sandbox, event, fixture, 's1');
      expect(result).toMatchObject({ status: 0, stdout: '' });
      expect(sessionIn(sandbox, 's1').state).toBe('working');
    },
  );

  it('leaves a done session done when a subagent such as the away summary stops', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
    sendHook(sandbox, 'subagent-stop', 'subagent-stop', 's1', { overrides: { agent_type: '' } });
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('counts the agents a finished session waits for, down to none', () => {
    const sandbox = createSandbox();
    const agent = (id: string, status = 'running') => ({ id, type: 'subagent', status });
    const shell = { id: 'b1', type: 'shell', status: 'running', command: 'npm run dev' };
    const awaited = () => agentsAwaitedBy(sessionIn(sandbox, 's1'));
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { background_tasks: [agent('a1'), agent('a2'), agent('a3', 'completed'), shell] },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('done');
    expect(awaited()).toBe(2);
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1');
    expect(awaited()).toBe(2);
    sendHook(sandbox, 'subagent-stop', 'subagent-stop', 's1', {
      overrides: { agent_id: 'a1', background_tasks: [agent('a1'), agent('a2'), shell] },
    });
    expect(awaited()).toBe(1);
    sendHook(sandbox, 'subagent-stop', 'subagent-stop', 's1', { overrides: { agent_type: '' } });
    expect(awaited()).toBe(1);
    sendHook(sandbox, 'stop', 'stop', 's1');
    expect(awaited()).toBe(0);
  });

  it('forgets the agents of the run before when a session starts again', () => {
    const sandbox = createSandbox();
    const background_tasks = [{ id: 'a1', type: 'subagent', status: 'running' }];
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { background_tasks } });
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    expect(agentsAwaitedBy(sessionIn(sandbox, 's1'))).toBe(0);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(sessionIn(sandbox, 's1').runningAgents).toBe(0);
  });

  it.each(['post-tool-use', 'subagent-stop'])('keeps a paused session paused on %s', (event) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    inDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    sendHook(sandbox, event, event, 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'paused', pauseReason: 'manual' });
  });

  it('leaves an ended session ended on late tool activity', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('ended');
  });

  it('records no session from tool activity it has never seen start', () => {
    const sandbox = createSandbox();
    expect(sendHook(sandbox, 'post-tool-use', 'post-tool-use', 'unknown').status).toBe(0);
    expect(() => sessionIn(sandbox, 'unknown')).toThrow(SessionNotFound);
  });

  it('keeps the previous last message when a stop carries none', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: null, stop_hook_active: false },
    });
    expect(sessionIn(sandbox, 's1').lastMessage).toBe('All tests pass');
  });

  it('marks the session as ended when it closes', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('ended');
  });
});
