import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  addTelegramBot,
  bindTelegramBot,
  databasePath,
  openDatabase,
  recordLaunch,
  reserveTelegramBot,
  setDefaultTelegramInstructions,
  setSessionTelegramInstructions,
  type TelegramBot,
  telegramBotOfSession,
  telegramDeclined,
  telegramInstructionsAtStart,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { contextOf, sendHook, sessionIn } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const channelArgs = '["--channels","plugin:telegram@claude-plugins-official"]';

function withDatabase<T>(sandbox: Sandbox, work: (db: DatabaseSync) => T): T {
  const db = openDatabase(databasePath(sandbox.home));
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function poolBot(sandbox: Sandbox): TelegramBot {
  return withDatabase(sandbox, (db) =>
    addTelegramBot(db, {
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: 'token',
    }),
  );
}

function botOf(sandbox: Sandbox, sessionId: string): TelegramBot | null {
  return withDatabase(sandbox, (db) => telegramBotOfSession(db, sessionId));
}

function botEnv(sandbox: Sandbox): NodeJS.ProcessEnv {
  return {
    TELEGRAM_STATE_DIR: join(sandbox.home, 'telegram', 'bots', '7000000001'),
    TABLINE_CLAUDE_ARGS: channelArgs,
  };
}

describe('Telegram bots in the session hooks', () => {
  it('binds the bot the session was launched with to the session at its start', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env: botEnv(sandbox) });
    expect(botOf(sandbox, 's1')?.id).toBe(bot.id);
  });

  it('remembers that a session was started without a bot, across /clear too', () => {
    const sandbox = createSandbox();
    const env = { TABLINE_TELEGRAM_DECLINED: '1' };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env });
    sendHook(sandbox, 'session-start', 'session-start-startup', 's3');
    const declined = (id: string) => withDatabase(sandbox, (db) => telegramDeclined(db, id));
    expect(['s1', 's2', 's3'].map(declined)).toEqual([true, true, false]);
  });

  it('binds no bot for a Telegram folder outside the tracker home', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { TELEGRAM_STATE_DIR: join(sandbox.root, 'channels', 'telegram') },
    });
    expect(botOf(sandbox, 's1')).toBeNull();
  });

  it('does not give the bot to a session run under the Claude of another session', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 'session-b', {
      env: { ...botEnv(sandbox), CLAUDE_CODE_SESSION_ID: 'session-a' },
    });
    expect(botOf(sandbox, 'session-b')).toBeNull();
  });

  it('releases the bot when the session ends and drops the channel from its launch', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    const env = botEnv(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', { env });
    expect(botOf(sandbox, 's1')).toBeNull();
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual([]);
  });

  it('drops the channel at the end even when the board released the bot first', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    const env = botEnv(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    withDatabase(sandbox, (db) => db.prepare('UPDATE telegram_bot SET session_id = NULL').run());
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', { env });
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual([]);
  });

  it('keeps the channel of a session that ends without a board bot', () => {
    const sandbox = createSandbox();
    const env = { TABLINE_CLAUDE_ARGS: channelArgs };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', { env });
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual([
      '--channels',
      'plugin:telegram@claude-plugins-official',
    ]);
  });

  it('hands the bot to the session that /clear starts in the same Claude', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    const env = { ...botEnv(sandbox), CLAUDE_PID: '4242' };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    sendHook(sandbox, 'session-end', 'session-end-clear', 's1', { env });
    expect(botOf(sandbox, 's1')?.id).toBe(bot.id);
    sendHook(sandbox, 'session-start', 'session-start-clear', 's2', { env });
    expect(botOf(sandbox, 's1')).toBeNull();
    expect(botOf(sandbox, 's2')?.id).toBe(bot.id);
    expect(sessionIn(sandbox, 's1').claudeArgs).toEqual([]);
    expect(sessionIn(sandbox, 's2').claudeArgs).toEqual([
      '--channels',
      'plugin:telegram@claude-plugins-official',
    ]);
  });

  it('does not take a bot bound to a session of another Claude process', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...botEnv(sandbox), CLAUDE_PID: '4242' },
    });
    sendHook(sandbox, 'session-start', 'session-start-startup', 's2', {
      env: { ...botEnv(sandbox), CLAUDE_PID: '4343' },
    });
    expect(botOf(sandbox, 's1')?.id).toBe(bot.id);
    expect(botOf(sandbox, 's2')).toBeNull();
  });

  it('releases nothing at the end of a process that ran without a board bot', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    withDatabase(sandbox, (db) => bindTelegramBot(db, bot.telegramBotId, 's1'));
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    expect(botOf(sandbox, 's1')?.id).toBe(bot.id);
  });

  it('releases nothing at the late end of a process whose bot the session no longer has', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    const other = withDatabase(sandbox, (db) =>
      addTelegramBot(db, { telegramBotId: '7000000002', username: 'tabline_2_bot', token: 't' }),
    );
    const env = botEnv(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    withDatabase(sandbox, (db) => {
      db.prepare('UPDATE telegram_bot SET session_id = NULL').run();
      bindTelegramBot(db, other.telegramBotId, 's1');
    });
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', { env });
    expect(botOf(sandbox, 's1')?.id).toBe(other.id);
  });

  it('keeps a bot bound by the board when the session starts without a bot folder', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    withDatabase(sandbox, (db) => bindTelegramBot(db, bot.telegramBotId, 's1'));
    sendHook(sandbox, 'session-start', 'session-start-resume', 's1');
    expect(botOf(sandbox, 's1')?.id).toBe(bot.id);
  });

  it('binds a reserved bot only for the launch it was reserved for', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    withDatabase(sandbox, (db) => reserveTelegramBot(db, bot.id, 'tabline-0000000c'));
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...botEnv(sandbox), TABLINE_LAUNCH_NAME: 'tabline-0000000a' },
    });
    expect(botOf(sandbox, 's1')).toBeNull();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's2', {
      env: { ...botEnv(sandbox), TABLINE_LAUNCH_NAME: 'tabline-0000000c' },
    });
    expect(botOf(sandbox, 's2')?.id).toBe(bot.id);
  });

  it('releases nothing at the late end of an older process of a resumed session', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    const env = { ...botEnv(sandbox), CLAUDE_PID: '4242' };
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    withDatabase(sandbox, (db) =>
      recordLaunch(db, 's1', {
        tmuxTarget: 'tabline-0000000b',
        tmuxSocket: '/tmp/sock',
        tmuxServerPid: null,
        claudePid: 999_999_999,
      }),
    );
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1', { env });
    expect(botOf(sandbox, 's1')?.id).toBe(bot.id);
  });
});

const instructionsLine = (text: string) =>
  `Telegram messages reach this session through the telegram channel. The user's instructions for them: ${text}`;

describe('Telegram reply instructions in the session-start context', () => {
  it('adds the default instructions after the card for a session with a board bot', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    sandbox.run(['card', 'new', 'Fix login']);
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, 'Answer briefly.');
    });
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: { ...botEnv(sandbox), TABLINE_CARD_ID: '1' },
    });
    const context = contextOf(result.stdout);
    expect(context).toContain('Fix login');
    expect(context.endsWith(`\n\n${instructionsLine('Answer briefly.')}`)).toBe(true);
  });

  it('uses the instructions of the session over the default', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    const env = botEnv(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, 'Answer briefly.');
      setSessionTelegramInstructions(db, 's1', 'Only report when done.');
    });
    const result = sendHook(sandbox, 'session-start', 'session-start-resume', 's1', { env });
    expect(contextOf(result.stdout)).toContain(instructionsLine('Only report when done.'));
    expect(contextOf(result.stdout)).not.toContain('Answer briefly.');
  });

  it('adds nothing when the instructions are empty', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    const env = botEnv(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, 'Answer briefly.');
      setSessionTelegramInstructions(db, 's1', '  ');
    });
    const result = sendHook(sandbox, 'session-start', 'session-start-resume', 's1', { env });
    expect(contextOf(result.stdout)).not.toContain('Telegram messages');
  });

  it('remembers the instructions a session with a board bot started with', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    const env = botEnv(sandbox);
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, ' Answer briefly. ');
    });
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1', { env });
    expect(withDatabase(sandbox, (db) => telegramInstructionsAtStart(db, 's1'))).toBe(
      'Answer briefly.',
    );
  });

  it('remembers no instructions for a session that starts without a board bot', () => {
    const sandbox = createSandbox();
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, 'Answer briefly.');
    });
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(withDatabase(sandbox, (db) => telegramInstructionsAtStart(db, 's1'))).toBeNull();
  });

  it('adds nothing for a session without a board bot', () => {
    const sandbox = createSandbox();
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, 'Answer briefly.');
    });
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    expect(contextOf(result.stdout)).not.toContain('Telegram messages');
  });

  it('adds nothing when the bot named in the environment belongs to another session', () => {
    const sandbox = createSandbox();
    const bot = poolBot(sandbox);
    sendHook(sandbox, 'session-start', 'session-start-startup', 's0');
    withDatabase(sandbox, (db) => {
      bindTelegramBot(db, bot.telegramBotId, 's0');
      setDefaultTelegramInstructions(db, 'Answer briefly.');
    });
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: botEnv(sandbox),
    });
    expect(contextOf(result.stdout)).not.toContain('Telegram messages');
    expect(botOf(sandbox, 's0')?.id).toBe(bot.id);
  });
});

const filesLine =
  'If the user sends /files in Telegram, run `tabline share --list` and reply with that list; when they pick a file, run `tabline share <path> "<title>"` to send it to them.';

describe('session files in the session-start context', () => {
  it('tells a session with a board bot how to answer /files, before the reply instructions', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, 'Answer briefly.');
    });
    const result = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: botEnv(sandbox),
    });
    expect(
      contextOf(result.stdout).endsWith(
        `\n\n${filesLine}\n\n${instructionsLine('Answer briefly.')}`,
      ),
    ).toBe(true);
  });

  it('tells it even when the reply instructions are empty, and says nothing without a bot', () => {
    const sandbox = createSandbox();
    poolBot(sandbox);
    withDatabase(sandbox, (db) => {
      setDefaultTelegramInstructions(db, ' ');
    });
    const withBot = sendHook(sandbox, 'session-start', 'session-start-startup', 's1', {
      env: botEnv(sandbox),
    });
    expect(contextOf(withBot.stdout).endsWith(`\n\n${filesLine}`)).toBe(true);
    const withoutBot = sendHook(sandbox, 'session-start', 'session-start-startup', 's2');
    expect(contextOf(withoutBot.stdout)).not.toContain('/files');
  });
});
