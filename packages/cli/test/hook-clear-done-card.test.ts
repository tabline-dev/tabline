import { attachSessionToCard, getCard, recordCardContext, setCardStatus } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { unattachedContext } from '../src/hooks/handle-hook.ts';
import {
  clearInto,
  contextOf,
  createCardIn,
  inDatabase,
  sendHook,
  sessionIn,
  takeCardOnS1,
} from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

describe('carrying the card over /clear', () => {
  const claude = { CLAUDE_PID: '4242' };

  it('uses TABLINE_CARD_ID when nothing was handed over', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Other');
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...claude, TABLINE_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBe(1);
  });

  it('does not reattach a done TABLINE_CARD_ID card after /clear', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    inDatabase(sandbox, (db) => setCardStatus(db, 1, 'done'));
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', {
      env: { ...claude, TABLINE_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(inDatabase(sandbox, (db) => getCard(db, 1)).status).toBe('done');
  });

  it('still opens a done card named by TABLINE_CARD_ID on a fresh start', () => {
    const sandbox = createSandbox();
    createCardIn(sandbox, 'Fix login');
    inDatabase(sandbox, (db) => setCardStatus(db, 1, 'done'));
    sendHook(sandbox, 'session-start', 'session-start-startup', 's2', {
      env: { TABLINE_CARD_ID: '1' },
    });
    expect(sessionIn(sandbox, 's2').cardId).toBe(1);
  });

  it('carries the card the session switched to over /clear, not the launch card', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    createCardIn(sandbox, 'Other');
    inDatabase(sandbox, (db) => {
      attachSessionToCard(db, 's1', 2);
      recordCardContext(db, 's1', 2);
    });
    expect(sessionIn(sandbox, 's1').cardId).toBe(2);
    const launchEnv = { ...claude, TABLINE_CARD_ID: '1' };
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: launchEnv });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: launchEnv });
    expect(sessionIn(sandbox, 's2').cardId).toBe(2);
  });

  it('does not carry a done card over /clear', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    inDatabase(sandbox, (db) => setCardStatus(db, 1, 'done'));
    const result = clearInto(sandbox, claude);
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(contextOf(result.stdout)).toContain(unattachedContext);
    expect(inDatabase(sandbox, (db) => getCard(db, 1)).status).toBe('done');
  });

  it('does not attach a card finished between the session end and the start', () => {
    const sandbox = createSandbox();
    takeCardOnS1(sandbox, claude);
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env: claude });
    inDatabase(sandbox, (db) => setCardStatus(db, 1, 'done'));
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env: claude });
    expect(sessionIn(sandbox, 's2').cardId).toBeNull();
    expect(inDatabase(sandbox, (db) => getCard(db, 1)).status).toBe('done');
  });
});
