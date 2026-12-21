import { addPlanItem, addPlanList, attachSessionToCard } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { cardAttachedNotice, cardContextReminder } from '../src/hooks/handle-hook.ts';
import {
  askingTheUser,
  guidanceWithoutCard,
  namingSteps,
  sharingRequestedFiles,
} from '../src/hooks/prompt-guidance.ts';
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
    expect(context).toContain(cardContextReminder);
    expect(context).toContain('(1 open step)');
    expect(sessionIn(sandbox, 's1').state).toBe('working');
    const second = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(contextOf(second.stdout)).not.toContain('Write the plan');
  });

  it('asks on every prompt for a plan while the card has no steps', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CARD_ID: '1' },
    });
    for (const prompt of ['Fix the login', 'And the logout']) {
      const context = contextOf(
        sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
          overrides: { prompt },
        }).stdout,
      );
      expect(context).toContain('card #1, whose plan is still empty');
      expect(context).toContain('tabline plan add');
      expect(context).not.toContain('Tracker card #1');
    }
  });

  it('asks on a prompt for a card when the session has none', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(contextOf(stdout)).toBe(guidanceWithoutCard);
    expect(guidanceWithoutCard).toContain('--under <n>');
  });

  it('counts the open steps of the card and asks to find or add the one the message is about', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login', ['Reproduce', 'Patch']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CARD_ID: '1' },
    });
    const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(contextOf(stdout)).toContain('card #1 (2 open steps)');
    expect(contextOf(stdout)).toContain('add what is missing');
    expect(contextOf(stdout)).toContain('tabline plan queue <n> <n>');
  });

  it.each([
    { state: 'without a card', cardTitle: null, steps: [] },
    { state: 'with an empty plan', cardTitle: 'Fix login', steps: [] },
    { state: 'with open steps', cardTitle: 'Fix login', steps: ['Reproduce'] },
  ])('reminds a session $state on every prompt to share a file the user asked for', (session) => {
    const sandbox = createSandbox();
    if (session.cardTitle !== null) createCardIn(sandbox, session.cardTitle, session.steps);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: session.cardTitle === null ? {} : { TABLINE_CARD_ID: '1' },
    });
    const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(contextOf(stdout)).toContain(sharingRequestedFiles);
    expect(sharingRequestedFiles).toContain('tabline share <path> "<title>"');
    expect(sharingRequestedFiles).toContain('write its file name or path there');
  });

  it.each([
    { state: 'without a card', cardTitle: null, steps: [] },
    { state: 'with an empty plan', cardTitle: 'Fix login', steps: [] },
    { state: 'with open steps', cardTitle: 'Fix login', steps: ['Reproduce'] },
  ])(
    'reminds a session $state on every prompt to ask the user with the question tool, not in text',
    (session) => {
      const sandbox = createSandbox();
      if (session.cardTitle !== null) createCardIn(sandbox, session.cardTitle, session.steps);
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: session.cardTitle === null ? {} : { TABLINE_CARD_ID: '1' },
      });
      const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
      expect(contextOf(stdout)).toContain(askingTheUser);
      expect(askingTheUser).toContain('AskUserQuestion');
    },
  );

  it.each([
    { state: 'without a card', cardTitle: null, steps: [] },
    { state: 'with an empty plan', cardTitle: 'Fix login', steps: [] },
    { state: 'with open steps', cardTitle: 'Fix login', steps: ['Reproduce'] },
  ])(
    'reminds a session $state on every prompt to name steps by card number and list, never by its own numbering',
    (session) => {
      const sandbox = createSandbox();
      if (session.cardTitle !== null) createCardIn(sandbox, session.cardTitle, session.steps);
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: session.cardTitle === null ? {} : { TABLINE_CARD_ID: '1' },
      });
      const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
      expect(contextOf(stdout)).toContain(namingSteps);
      expect(namingSteps).toContain('step 20.6 of list Landing');
      expect(namingSteps).toContain('step 3 of list "Stage 4"');
      expect(namingSteps).toContain('Never refer to work by the numbering of your own message');
    },
  );

  it.each([
    'Work on step 1 of tracker card #1 and keep the card current: Reproduce',
    'Question about step 1 "Reproduce" on card #1: why. Answer it; do not start the step.',
  ])(
    'reminds only about sharing files, asking with the question tool and naming steps in a message that names its step: %s',
    (prompt) => {
      const sandbox = createSandbox();
      createCardIn(sandbox, 'Fix login', ['Reproduce']);
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TABLINE_CARD_ID: '1' },
      });
      const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
        overrides: { prompt },
      });
      expect(contextOf(stdout)).toBe(`${sharingRequestedFiles} ${askingTheUser} ${namingSteps}`);
    },
  );

  it('adds nothing to a message that comes from Claude Code', () => {
    const prompt = '<task-notification>\n<task-id>b1</task-id>\n</task-notification>';
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login', ['Reproduce']);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CARD_ID: '1' },
    });
    const { stdout } = sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1', {
      overrides: { prompt },
    });
    expect(stdout).toBe('');
  });

  it('does not repeat the card on the next prompt after the agent created its own card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'new', 'TG Bot'], { env: { TABLINE_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(1);
    expect(
      contextOf(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout),
    ).not.toContain('Tracker card #1');
  });

  it('does not repeat the card on the next prompt after the agent took a card', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'TG Bot');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'take', '1'], { env: { TABLINE_SESSION_ID: 's1' } });
    expect(sessionIn(sandbox, 's1').cardId).toBe(1);
    expect(
      contextOf(sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1').stdout),
    ).not.toContain('Tracker card #1');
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
      env: { TABLINE_CARD_ID: '1' },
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
