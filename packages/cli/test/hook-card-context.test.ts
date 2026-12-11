import { addPlanItem, addPlanList, attachSessionToCard } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { cardAttachedNotice, cardContextReminder } from '../src/hooks/handle-hook.ts';
import { contextOf, createCardIn, inDatabase, sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

describe('card context after the session started', () => {
  function bindInDatabase(sandbox: Sandbox, sessionId: string, cardId: number) {
    inDatabase(sandbox, (db) => attachSessionToCard(db, sessionId, cardId));
  }

  it('gives a session bound to a card after it started the card on its next prompt, once', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    createCardIn(sandbox, 'TG Bot', ['Write the plan']);
    bindInDatabase(sandbox, 's1', 1);
    const first = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(first.status).toBe(0);
    const output: unknown = JSON.parse(first.stdout);
    expect(output).toMatchObject({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit' } });
    const context = contextOf(first.stdout);
    expect(context.startsWith(cardAttachedNotice(1))).toBe(true);
    expect(context).toContain('Tracker card #1: TG Bot [in_progress]');
    expect(context).toContain('[ ] 1. Write the plan');
    expect(context.endsWith(cardContextReminder)).toBe(true);
    expect(sessionIn(sandbox, 's1').state).toBe('working');
    const second = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(second.stdout).toBe('');
  });

  it('gives nothing more on a prompt to a session that started with its card', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CARD_ID: '1' },
    });
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('gives nothing on a prompt to a session without a card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('gives nothing on the next prompt after the agent created its own card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'new', 'TG Bot'], { env: { TRK_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(1);
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('gives nothing on the next prompt after the agent took a card', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'TG Bot');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'take', '1'], { env: { TRK_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(1);
    expect(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout).toBe('');
  });

  it('words the card given after start neutrally', () => {
    expect(cardAttachedNotice(7)).toBe(
      'This session works on tracker card #7. The card follows.\n\n',
    );
  });

  it('gives the new card when the session moves to another card', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'First');
    createCardIn(sandbox, 'Second');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TRK_CARD_ID: '1' },
    });
    bindInDatabase(sandbox, 's1', 2);
    const context = contextOf(
      sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout,
    );
    expect(context).toContain('Tracker card #2: Second');
  });

  it('gives only the working list of the card and names its other lists in one line', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    createCardIn(sandbox, 'TG Bot', ['Write the plan']);
    inDatabase(sandbox, (db) => {
      const ideas = addPlanList(db, 1, 'Ideas');
      addPlanItem(db, 1, 'Voice messages', 'user', { listId: ideas.id });
    });
    bindInDatabase(sandbox, 's1', 1);
    const context = contextOf(
      sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout,
    );
    expect(context).toContain('Plan, list Main (0/1 done):\n  [ ] 1. Write the plan');
    expect(context).toContain('Other lists: Ideas (1 open)');
    expect(context).not.toContain('Voice messages');
  });
});
