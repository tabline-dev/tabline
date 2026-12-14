import { describe, expect, it } from 'vitest';
import { sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

describe('session state hooks', () => {
  it.each([
    'permission_prompt',
    'elicitation_dialog',
    'agent_needs_input',
    'worker_permission_prompt',
    'elicitation_url_dialog',
  ])('marks the session as asking the user on notification %s', (notificationType) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1', {
      overrides: { notification_type: notificationType },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
  });

  it('keeps the question Claude asks apart from its last reply', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'stop', 'stop', 's1', {
      overrides: { last_assistant_message: 'All tests pass', stop_hook_active: false },
    });
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'asking',
      askingMessage: 'Claude needs your permission',
      lastMessage: 'All tests pass',
    });
  });

  it.each([
    ['pre-tool-use', 'pre-tool-use'],
    ['post-tool-use', 'post-tool-use'],
    ['post-tool-use-failure', 'post-tool-use-failure'],
    ['permission-denied', 'permission-denied'],
    ['subagent-stop', 'subagent-stop'],
  ])("keeps a session asking when a subagent's %s arrives", (event, fixture) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, event, fixture, 's1', { overrides: { agent_id: 'a1b2c3d4' } });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'asking',
      askingMessage: 'Claude needs your permission',
    });
  });

  it("keeps a session asking when the main agent's next tool call starts", () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
  });

  it('keeps a permission prompt asking while a parallel subagent works, until the permitted tool has run', () => {
    const sandbox = createSandbox();
    const subagent = { overrides: { agent_id: 'a1b2c3d4' } };
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', subagent);
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', subagent);
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', askingMessage: null });
  });

  it.each([
    ["auto mode denies the main agent's call", 'permission-denied'],
    ['permitted tool fails', 'post-tool-use-failure'],
  ])('leaves asking when the %s', (_, event) => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, event, event, 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'working', askingMessage: null });
  });

  it('marks the turn done when the user denies the permission prompt', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'interrupt', 'interrupt', 's1');
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'done', askingMessage: null });
  });

  it('keeps a session asking when Claude Code reports it idle with the question open', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
  });

  it("leaves asking once the main agent's permitted tool has run", () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'notification', 'notification-permission-prompt', 's1');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('keeps the state on a notification that does not wait for the user', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1', {
      overrides: { notification_type: 'auth_success' },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('stays done when an internal agent uses a tool after the turn ended', () => {
    const sandbox = createSandbox();
    const internalAgent = { overrides: { agent_id: 'a1b2c3d4' } };
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', internalAgent);
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('works again when the main agent uses a tool after the turn ended', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sendHook(sandbox, 'stop', 'stop', 's1', { overrides: { stop_hook_active: false } });
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });
});
