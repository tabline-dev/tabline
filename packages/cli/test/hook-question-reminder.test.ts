import { pauseSession } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  createCardIn,
  inDatabase,
  sendHook,
  sessionIn,
  startSessionOnCardIn,
} from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

function sessionOnCard(): Sandbox {
  const sandbox = createSandbox();
  startSessionOnCardIn(sandbox, 's1', createCardIn(sandbox, 'Release', ['Publish']).id);
  sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
  return sandbox;
}

function stopSaying(sandbox: Sandbox, message: string, stopHookActive = false): string {
  const result = sendHook(sandbox, 'stop', 'stop', 's1', {
    overrides: { last_assistant_message: message, stop_hook_active: stopHookActive },
  });
  expect(result.status).toBe(0);
  return result.stdout;
}

describe('the reminder to ask the user on the card', () => {
  it('holds a session once whose reply ends by asking the user in prose', () => {
    const sandbox = sessionOnCard();
    const held: unknown = JSON.parse(
      stopSaying(sandbox, 'Both sites are deployed.\n\nPush the three commits to GitHub?'),
    );
    expect(held).toMatchObject({ decision: 'block' });
    expect(JSON.stringify(held)).toContain('AskUserQuestion');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
    expect(stopSaying(sandbox, 'Asked on the card.', true)).toBe('');
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it.each([
    ['in Russian', 'Готово.\n\nОтправить коммиты на GitHub?'],
    ['in bold', 'Готово.\n\n**Сделать оба?**'],
    [
      'after the code block of the commands',
      'Run this:\n\n```\nnpm publish\n```\n\nShall I check it after?',
    ],
  ])('holds a reply that ends with a question %s', (_case, message) => {
    expect(JSON.parse(stopSaying(sessionOnCard(), message))).toMatchObject({ decision: 'block' });
  });

  it.each([
    [
      'a question earlier in the reply',
      'Why did it fail? The cache was stale.\n\nFixed and pushed.',
    ],
    ['a question inside a code block', 'The prompt reads:\n\n```\nContinue?\n```'],
    ['a plain report', 'All 5646 tests pass.'],
  ])('lets the session stop for %s', (_case, message) => {
    const sandbox = sessionOnCard();
    expect(stopSaying(sandbox, message)).toBe('');
    expect(sessionIn(sandbox, 's1').state).toBe('done');
  });

  it('lets a session without a card ask in its reply', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(stopSaying(sandbox, 'Push the commits?')).toBe('');
  });

  it('lets a paused session stop', () => {
    const sandbox = sessionOnCard();
    inDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    expect(stopSaying(sandbox, 'Push the commits?')).toBe('');
  });
});
