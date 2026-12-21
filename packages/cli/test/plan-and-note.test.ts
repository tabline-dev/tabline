import {
  addPlanItem,
  addPlanList,
  databasePath,
  listNotes,
  listPlanItems,
  openDatabase,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { createCardIn, inDatabase, sendHook } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

function sandboxWithCard() {
  const sandbox = createSandbox();
  createCardIn(sandbox, 'Fix login', ['Reproduce', 'Patch']);
  return sandbox;
}

describe('tabline plan', () => {
  it('checks an item on a given card', () => {
    const sandbox = sandboxWithCard();
    expect(sandbox.run(['plan', 'check', '1', '--card', '1']).stdout).toBe('[x] 1. Reproduce\n');
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('Plan (1/2 done):');
  });

  it('unchecks an item', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'uncheck', '1', '--card', '1']).stdout).toBe('[ ] 1. Reproduce\n');
  });

  it('echoes the text of the step it checked, unchecked or edited', () => {
    const sandbox = sandboxWithCard();
    expect(sandbox.run(['plan', 'check', '2', '--card', '1']).stdout).toContain('Patch');
    expect(sandbox.run(['plan', 'uncheck', '2', '--card', '1']).stdout).toContain('Patch');
    expect(sandbox.run(['plan', 'edit', '1', 'Reproduce twice', '--card', '1']).stdout).toContain(
      'Reproduce twice',
    );
  });

  it('adds an item at the end of the plan', () => {
    expect(sandboxWithCard().run(['plan', 'add', 'Write a test', '--card', '1']).stdout).toBe(
      '[ ] 3. Write a test\n',
    );
  });

  it('marks the step the agent starts and echoes it', () => {
    const sandbox = sandboxWithCard();
    expect(sandbox.run(['plan', 'start', '2', '--card', '1']).stdout).toBe('[ ] 2. Patch\n');
    const db = openDatabase(databasePath(sandbox.home));
    try {
      expect(listPlanItems(db, 1).map((item) => item.startedAt !== null)).toEqual([false, true]);
    } finally {
      db.close();
    }
  });

  it('moves the started mark to the step the agent starts next', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'start', '1', '--card', '1']);
    sandbox.run(['plan', 'start', '2', '--card', '1']);
    const db = openDatabase(databasePath(sandbox.home));
    try {
      expect(listPlanItems(db, 1).map((item) => item.startedAt !== null)).toEqual([false, true]);
    } finally {
      db.close();
    }
  });

  it('keeps the steps already started when the agent starts another with --also', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'start', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'start', '2', '--also', '--card', '1']).stdout).toBe(
      '[ ] 2. Patch\n',
    );
    const db = openDatabase(databasePath(sandbox.home));
    try {
      expect(listPlanItems(db, 1).map((item) => item.startedAt !== null)).toEqual([true, true]);
    } finally {
      db.close();
    }
  });

  it('shows the steps the user asked for in the chat as queued until each one starts', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'TG Bot', ['Stop', 'Send links', 'Announce', 'Copy']);
    const env = { TABLINE_CARD_ID: '1', TABLINE_SESSION_ID: 's1' };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(sandbox.run(['plan', 'queue', '1', '2', '3'], { env }).stdout).toBe(
      '[ ] 1. Stop\n[ ] 2. Send links\n[ ] 3. Announce\n',
    );
    const queued = sandbox.run(['card', 'show', '1']).stdout;
    expect(queued).toContain('1. Stop (queued 1)');
    expect(queued).toContain('2. Send links (queued 2)');
    expect(queued).toContain('3. Announce (queued 3)');
    expect(queued).not.toContain('Copy (queued');
    sandbox.run(['plan', 'start', '1'], { env });
    const started = sandbox.run(['card', 'show', '1']).stdout;
    expect(started).toContain('1. Stop (in progress)');
    expect(started).toContain('2. Send links (queued 1)');
    expect(started).toContain('3. Announce (queued 2)');
  });

  it('keeps a started step in progress when it is queued together with the next ones', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'TG Bot', ['Stop', 'Send links']);
    const env = { TABLINE_CARD_ID: '1', TABLINE_SESSION_ID: 's1' };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    sandbox.run(['plan', 'start', '1'], { env });
    sandbox.run(['plan', 'queue', '1', '2'], { env });
    const shown = sandbox.run(['card', 'show', '1']).stdout;
    expect(shown).toContain('1. Stop (in progress)');
    expect(shown).toContain('2. Send links (queued 1)');
  });

  it.each([
    { wrong: 'done', numbers: ['2', '1'], stderr: 'tabline: Step 1 of card #1 is already done\n' },
    { wrong: 'missing', numbers: ['2', '5'], stderr: 'tabline: Card #1 has no plan item 5\n' },
  ])('queues none of the steps when one of them is $wrong', ({ numbers, stderr }) => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'queue', ...numbers, '--card', '1'])).toMatchObject({
      status: 1,
      stderr,
    });
    const sentAt = inDatabase(sandbox, (db) => listPlanItems(db, 1).map((item) => item.sentAt));
    expect(sentAt).toEqual([null, null]);
  });

  it('asks for the step numbers when none are given to queue', () => {
    const result = sandboxWithCard().run(['plan', 'queue', '--card', '1']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('tabline plan queue <n> [<n> ...]');
  });

  it('refuses to start a step the card does not have', () => {
    expect(sandboxWithCard().run(['plan', 'start', '5', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #1 has no plan item 5\n',
    });
  });

  it('refuses to start a step that is already done and keeps the started step', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'start', '2', '--card', '1']);
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'start', '1', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Step 1 of card #1 is already done\n',
    });
    const db = openDatabase(databasePath(sandbox.home));
    try {
      expect(listPlanItems(db, 1).map((item) => item.startedAt !== null)).toEqual([false, true]);
    } finally {
      db.close();
    }
  });

  it('pauses a step and resumes it, naming its status', () => {
    const sandbox = sandboxWithCard();
    expect(sandbox.run(['plan', 'pause', '2', '--card', '1']).stdout).toBe(
      '[ ] 2. Patch (paused)\n',
    );
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('  [ ] 2. Patch (paused)\n');
    expect(sandbox.run(['plan', 'resume', '2', '--card', '1']).stdout).toBe('[ ] 2. Patch\n');
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('  [ ] 2. Patch\n');
  });

  it('resumes a started step that was paused back in progress', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'start', '1', '--card', '1']);
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain(
      '  [ ] 1. Reproduce (in progress)\n',
    );
    sandbox.run(['plan', 'pause', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'resume', '1', '--card', '1']).stdout).toBe(
      '[ ] 1. Reproduce (in progress)\n',
    );
  });

  it("keeps today's card show lines for open and done steps", () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain(
      'Plan (1/2 done):\n  [x] 1. Reproduce\n  [ ] 2. Patch\n',
    );
  });

  it('refuses to pause a done step and leaves it done', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'pause', '1', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Step 1 of card #1 is done, so it cannot be paused\n',
    });
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('  [x] 1. Reproduce\n');
  });

  it('refuses to pause a step the card does not have', () => {
    expect(sandboxWithCard().run(['plan', 'pause', '9', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #1 has no plan item 9\n',
    });
  });

  it('renames an item', () => {
    expect(
      sandboxWithCard().run(['plan', 'edit', '2', 'Patch the cookie', '--card', '1']).stdout,
    ).toBe('[ ] 2. Patch the cookie\n');
  });

  it('moves an item to the position the agent will do it in and echoes it there', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'add', 'Ship', '--card', '1']);
    expect(sandbox.run(['plan', 'move', '3', '1', '--card', '1']).stdout).toBe('[ ] 1. Ship\n');
    const db = openDatabase(databasePath(sandbox.home));
    try {
      expect(listPlanItems(db, 1).map((item) => item.text)).toEqual(['Ship', 'Reproduce', 'Patch']);
    } finally {
      db.close();
    }
  });

  it('refuses to move an item to a position the card does not have', () => {
    expect(sandboxWithCard().run(['plan', 'move', '1', '3', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #1 has no plan item 3\n',
    });
  });

  it('removes an item and numbers the rest without a gap', () => {
    const sandbox = sandboxWithCard();
    sandbox.run(['plan', 'add', 'Ship', '--card', '1']);
    expect(sandbox.run(['plan', 'remove', '2', '--card', '1']).stdout).toBe(
      'Removed [ ] 2. Patch\n',
    );
    const shown = sandbox.run(['card', 'show', '1']).stdout;
    expect(shown).toContain('Plan (0/2 done):\n  [ ] 1. Reproduce\n  [ ] 2. Ship');
    expect(shown).not.toContain('Patch');
  });

  it('refuses to remove an item the card does not have', () => {
    expect(sandboxWithCard().run(['plan', 'remove', '3', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #1 has no plan item 3\n',
    });
  });

  it('fails for an item the card does not have', () => {
    expect(sandboxWithCard().run(['plan', 'check', '9', '--card', '1'])).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #1 has no plan item 9\n',
    });
  });

  it('refuses to add an item without text', () => {
    const result = sandboxWithCard().run(['plan', 'add', '   ', '--card', '1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('A plan item needs text');
  });

  it('refuses to rename an item to nothing', () => {
    const result = sandboxWithCard().run(['plan', 'edit', '1', '--card', '1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('A plan item needs text');
  });

  it('prints the usage for an unknown plan command', () => {
    const result = sandboxWithCard().run(['plan', 'shuffle', '--card', '1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('tabline plan check');
  });

  it('rejects an item number that is not a positive integer', () => {
    const result = sandboxWithCard().run(['plan', 'check', 'two', '--card', '1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Expected a plan item number');
  });
});

describe('tabline note', () => {
  it('adds a note written by the user', () => {
    const sandbox = sandboxWithCard();
    expect(sandbox.run(['note', 'Check Safari too', '--card', '1']).stdout).toBe(
      'Added a note to card #1\n',
    );
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain('you: Check Safari too');
  });
});

describe('tabline note without text', () => {
  it('refuses an empty note', () => {
    const result = sandboxWithCard().run(['note', '  ', '--card', '1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('A note needs text');
  });
});

describe('inside a session', () => {
  const env = { TABLINE_SESSION_ID: 's1' };

  function sandboxWithAttachedSession() {
    const sandbox = sandboxWithCard();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sandbox.run(['card', 'take', '1'], { env });
    return sandbox;
  }

  function readCard<T>(sandbox: Sandbox, read: (db: ReturnType<typeof openDatabase>) => T): T {
    const db = openDatabase(databasePath(sandbox.home));
    try {
      return read(db);
    } finally {
      db.close();
    }
  }

  it("checks an item on the session's card and records the session as the one who checked it", () => {
    const sandbox = sandboxWithAttachedSession();
    expect(sandbox.run(['plan', 'check', '1'], { env }).stdout).toBe('[x] 1. Reproduce\n');
    expect(readCard(sandbox, (db) => listPlanItems(db, 1))[0]?.doneBy).toBe('s1');
  });

  it('records the session as the one who added a step', () => {
    const sandbox = sandboxWithAttachedSession();
    sandbox.run(['plan', 'add', 'Ship'], { env });
    expect(readCard(sandbox, (db) => listPlanItems(db, 1))[2]?.addedBy).toBe('s1');
  });

  it('records the session as the one who reworded a step', () => {
    const sandbox = sandboxWithAttachedSession();
    sandbox.run(['plan', 'edit', '2', 'Patch the cookie path'], { env });
    expect(readCard(sandbox, (db) => listPlanItems(db, 1))[1]?.editedBy).toBe('s1');
  });

  it('signs a note written inside a session with the session', () => {
    const sandbox = sandboxWithAttachedSession();
    sandbox.run(['note', 'Patched the cookie'], { env });
    expect(readCard(sandbox, (db) => listNotes(db, 1))[0]?.author).toBe('s1');
  });
});

describe('tabline plan with several lists', () => {
  function sandboxWithLists() {
    const sandbox = sandboxWithCard();
    inDatabase(sandbox, (db) => {
      const bugs = addPlanList(db, 1, 'Bugs');
      addPlanItem(db, 1, 'Crash on save', 'user', { listId: bugs.id });
      addPlanList(db, 1, 'Ideas');
    });
    return sandbox;
  }

  it('acts on the working list unless --list names another one', () => {
    const sandbox = sandboxWithLists();
    expect(sandbox.run(['plan', 'check', '1', '--card', '1']).stdout).toBe('[x] 1. Reproduce\n');
    expect(sandbox.run(['plan', 'check', '1', '--list', 'bugs', '--card', '1']).stdout).toBe(
      '[x] 1. Crash on save\n',
    );
    expect(sandbox.run(['plan', 'add', 'Dark mode', '--list', 'Ideas', '--card', '1']).stdout).toBe(
      '[ ] 1. Dark mode\n',
    );
    expect(sandbox.run(['plan', 'add', 'Freeze', '--list', 'Bugs', '--card', '1']).stdout).toBe(
      '[ ] 2. Freeze\n',
    );
    sandbox.run(['plan', 'move', '2', '1', '--list', 'Bugs', '--card', '1']);
    sandbox.run(['plan', 'edit', '1', 'Freeze on open', '--list', 'Bugs', '--card', '1']);
    expect(sandbox.run(['plan', 'start', '1', '--list', 'Bugs', '--card', '1']).stdout).toBe(
      '[ ] 1. Freeze on open\n',
    );
    expect(sandbox.run(['plan', 'uncheck', '2', '--list', 'Bugs', '--card', '1']).stdout).toBe(
      '[ ] 2. Crash on save\n',
    );
    expect(sandbox.run(['plan', 'remove', '1', '--list', 'Bugs', '--card', '1']).stdout).toBe(
      'Removed [ ] 1. Freeze on open\n',
    );
    expect(inDatabase(sandbox, (db) => listPlanItems(db, 1).map((item) => item.text))).toEqual([
      'Reproduce',
      'Patch',
      'Crash on save',
      'Dark mode',
    ]);
  });

  it('names the lists the card has when --list matches none', () => {
    expect(
      sandboxWithLists().run(['plan', 'check', '1', '--list', 'Later', '--card', '1']),
    ).toMatchObject({
      status: 1,
      stderr: 'tabline: Card #1 has no plan list "Later" (lists: Main, Bugs, Ideas)\n',
    });
  });

  it('prints the lists with their open and total steps and marks the working one', () => {
    const sandbox = sandboxWithLists();
    sandbox.run(['plan', 'check', '1', '--card', '1']);
    expect(sandbox.run(['plan', 'lists', '--card', '1']).stdout).toBe(
      ['* Main: 1 open of 2 (working)', '  Bugs: 1 open of 1', '  Ideas: 0 open of 0', ''].join(
        '\n',
      ),
    );
  });

  it('shows the working list in tabline card show and sums up the others', () => {
    const shown = sandboxWithLists().run(['card', 'show', '1']).stdout;
    expect(shown).toContain('Plan, list Main (0/2 done):\n  [ ] 1. Reproduce\n  [ ] 2. Patch\n');
    expect(shown).toContain('Other lists: Bugs (1 open), Ideas (0 open)');
    expect(shown).not.toContain('Crash on save');
  });

  it('keeps tabline card show unchanged for a card with only its Main list', () => {
    const shown = sandboxWithCard().run(['card', 'show', '1']).stdout;
    expect(shown).toContain('Plan (0/2 done):\n  [ ] 1. Reproduce\n  [ ] 2. Patch');
    expect(shown).not.toContain('Other lists');
    expect(shown).not.toContain('Main');
  });
});
