import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addNote,
  createCard,
  createLaunchProfile,
  deleteNote,
  ensureProject,
  replaceClaudeArgs,
  sessionLaunchProfileId,
  setCardStatus,
  setPlanItemDone,
  setSessionLaunchProfile,
  userAuthor,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  cardContextReminder,
  contextLimit,
  continueInProgressInstruction,
  unattachedContext,
} from '../src/hooks/handle-hook.ts';
import { contextOf, createCardIn, inDatabase, sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

describe('tabline hook session-start', () => {
  it('tells an agent without a card how to get one', () => {
    const sandbox = createSandbox();
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(result.status).toBe(0);
    expect(contextOf(result.stdout)).toBe(unattachedContext);
    expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'idle', cardId: null });
  });

  it('records the folder the session started in, which later hooks do not change', () => {
    const sandbox = createSandbox();
    const subfolder = join(sandbox.project, 'packages', 'web');
    mkdirSync(subfolder, { recursive: true });
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      overrides: { cwd: subfolder },
    });
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(sessionIn(sandbox, 's1').cwd).toBe(subfolder);
  });

  it('exports the session id to the agent shell through CLAUDE_ENV_FILE', () => {
    const sandbox = createSandbox();
    const envFile = join(sandbox.root, 'claude-env');
    writeFileSync(envFile, '');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { CLAUDE_ENV_FILE: envFile },
    });
    expect(readFileSync(envFile, 'utf8')).toBe("export TABLINE_SESSION_ID='s1'\n");
  });

  it('writes a session id with a single quote safely to CLAUDE_ENV_FILE', () => {
    const sandbox = createSandbox();
    const envFile = join(sandbox.root, 'claude-env');
    writeFileSync(envFile, '');
    sendHook(sandbox, 'session-start', 'session-start-startup', "it's", {
      env: { CLAUDE_ENV_FILE: envFile },
    });
    expect(readFileSync(envFile, 'utf8')).toBe("export TABLINE_SESSION_ID='it'\\''s'\n");
  });

  it('attaches the card named by TABLINE_CARD_ID and shows its plan', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login', ['Reproduce']);
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TABLINE_CARD_ID: '1' },
      }).stdout,
    );
    expect(context).toContain('Tracker card #1: Fix login [in_progress]');
    expect(context).toContain('[ ] 1. Reproduce');
    expect(context.endsWith(cardContextReminder)).toBe(true);
  });

  it('numbers the recent notes it shows as the board does, counting a deleted one out', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    inDatabase(sandbox, (db) => {
      for (const body of ['One', 'Two', 'Three', 'Four', 'Five']) addNote(db, 1, 'user', body);
      deleteNote(db, 1, 2);
    });
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TABLINE_CARD_ID: '1' },
      }).stdout,
    );
    expect(context).toMatch(
      /- note 2, [^\n]* UTC, you: Three\n- note 3, [^\n]*Four\n- note 4, [^\n]*Five/,
    );
    expect(context).not.toContain('One');
  });

  it('records the Claude arguments the tracker launched the session with', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CLAUDE_ARGS: '["--channels","plugin:telegram@claude-plugins-official"]' },
    });
    sendHook(sandbox, 'stop', 'stop', 's1');
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual([
      '--channels',
      'plugin:telegram@claude-plugins-official',
    ]);
  });

  it('keeps arguments the board saved while the session runs when later hooks carry the launch ones', () => {
    const sandbox = createSandbox();
    const opus = { TABLINE_CLAUDE_ARGS: '["--model","opus"]' };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env: opus });
    inDatabase(sandbox, (db) => replaceClaudeArgs(db, 's1', ['--model', 'sonnet']));
    sendHook(sandbox, 'stop', 'stop', 's1', { env: opus });
    sendHook(sandbox, 'notification', 'notification-idle-prompt', 's1', { env: opus });
    sendHook(sandbox, 'session-start', 'session-start-compact', 's1', { env: opus });
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual(['--model', 'sonnet']);
  });

  it('takes the arguments of a new launch of the session over the stored ones', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CLAUDE_ARGS: '["--model","opus"]' },
    });
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { TABLINE_CLAUDE_ARGS: '["--model","sonnet"]' },
    });
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual(['--model', 'sonnet']);
  });

  it('fills unknown arguments from any hook that carries them', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sendHook(sandbox, 'stop', 'stop', 's1', { env: { TABLINE_CLAUDE_ARGS: '["--verbose"]' } });
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual(['--verbose']);
  });

  it('keeps the recorded arguments when Claude is resumed outside the tracker', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CLAUDE_ARGS: '["--channels","x"]' },
    });
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1');
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual(['--channels', 'x']);
  });

  it.each(['', 'not json', '{"a":1}', '["ok",2]', 'null'])(
    'starts the session and records no arguments from a TABLINE_CLAUDE_ARGS of %j',
    (value) => {
      const sandbox = createSandbox();
      const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TABLINE_CLAUDE_ARGS: value },
      });
      expect(result.status).toBe(0);
      expect(sessionIn(sandbox, 's1')).toMatchObject({ state: 'idle', claudeArgs: null });
    },
  );

  it('records the launch profile a new launch carried', () => {
    const sandbox = createSandbox();
    const profileId = inDatabase(
      sandbox,
      (db) =>
        createLaunchProfile(db, {
          name: 'Issue',
          command: 'claude-issue',
          environment: {},
          args: [],
        }).id,
    );
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_LAUNCH_PROFILE: String(profileId) },
    });
    expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, 's1'))).toBe(profileId);
  });

  it('keeps the profile chosen in the board when a running session starts again from a compaction', () => {
    const sandbox = createSandbox();
    const [issue, nomina] = inDatabase(sandbox, (db) => [
      createLaunchProfile(db, { name: 'Issue', command: 'claude-issue', environment: {}, args: [] })
        .id,
      createLaunchProfile(db, {
        name: 'Nomina',
        command: 'claude-nomina',
        environment: {},
        args: [],
      }).id,
    ]);
    const launched = { TABLINE_LAUNCH_PROFILE: String(issue) };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env: launched });
    inDatabase(sandbox, (db) => {
      setSessionLaunchProfile(db, 's1', nomina);
    });
    sendHook(sandbox, 'session-start', 'session-start-compact', 's1', { env: launched });
    expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, 's1'))).toBe(nomina);
  });

  it('records the launch profile of a wrapper that resumes its session, unless the session has one', () => {
    const sandbox = createSandbox();
    const [issue, nomina] = inDatabase(sandbox, (db) => [
      createLaunchProfile(db, { name: 'Issue', command: 'claude-issue', environment: {}, args: [] })
        .id,
      createLaunchProfile(db, {
        name: 'Nomina',
        command: 'claude-nomina',
        environment: {},
        args: [],
      }).id,
    ]);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { TABLINE_LAUNCH_PROFILE: String(nomina) },
    });
    expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, 's1'))).toBe(nomina);
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1', {
      env: { TABLINE_LAUNCH_PROFILE: String(issue) },
    });
    expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, 's1'))).toBe(nomina);
  });

  it.each(['', 'x', '0', '99'])(
    'starts the session on the Default profile from a TABLINE_LAUNCH_PROFILE of %j',
    (value) => {
      const sandbox = createSandbox();
      const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
        env: { TABLINE_LAUNCH_PROFILE: value },
      });
      expect(result.status).toBe(0);
      expect(inDatabase(sandbox, (db) => sessionLaunchProfileId(db, 's1'))).toBeNull();
    },
  );

  it('keeps the card of a resumed session', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CARD_ID: '1' },
    });
    const resumed = sendHook(sandbox, 'session-start', 'session-start-resume', 's1');
    expect(contextOf(resumed.stdout)).toContain('Tracker card #1: Fix login');
  });
});

describe('tabline hook session-start after /clear', () => {
  it('lists the in-progress cards of the project for an unattached session', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login', ['Reproduce', 'Patch']);
    createCardIn(sandbox, 'Untouched');
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TABLINE_CARD_ID: '1' },
    });
    inDatabase(sandbox, (db) => setPlanItemDone(db, 1, 1, true, userAuthor));
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 's2').stdout,
    );
    expect(context).toBe(
      `${unattachedContext}${continueInProgressInstruction}\n- #1 Fix login (1/2 done)`,
    );
  });

  it('keeps the plain instruction when no card is in progress', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Backlog only');
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 's2').stdout,
    );
    expect(context).toBe(unattachedContext);
  });

  it('stays within the context limit with many in-progress cards', () => {
    const sandbox = createSandbox();
    inDatabase(sandbox, (db) => {
      const projectId = ensureProject(db, sandbox.project).id;
      for (let number = 1; number <= 25; number += 1) {
        const title = `Card ${String(number)} ${'x'.repeat(500)}`;
        const card = createCard(db, { projectId, title, createdBy: 'user' });
        setCardStatus(db, card.id, 'in_progress');
      }
    });
    const context = contextOf(
      sendHook(sandbox, 'session-start', 'session-start-clear', 'fresh').stdout,
    );
    expect(context).toContain('- #25 Card 25');
    expect(context.length).toBeLessThanOrEqual(contextLimit);
  });

  it('ignores a TABLINE_CARD_ID that is not a plain positive integer', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    for (const hint of ['0x1', '1e0', ' 1', '0']) {
      sendHook(sandbox, 'session-start', 'session-start-startup', `s${hint}`, {
        env: { TABLINE_CARD_ID: hint },
      });
      expect(sessionIn(sandbox, `s${hint}`).cardId).toBeNull();
    }
  });
});
