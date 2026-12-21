import { mkdirSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addTelegramBot,
  attachSessionToCard,
  bindTelegramBot,
  createCard,
  ensureProject,
  listNotes,
  sessionFilesOf,
} from '@tracker/core';
import { sharedFileNoteBody } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { type BotApiAnswer, type FakeBotApi, startFakeBotApi } from './fake-bot-api.ts';
import { inDatabase, sendHook } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const ownerChatId = '424242';
const bigFileBytes = 60 * 1024 * 1024;

function sessionOnCard(sandbox: Sandbox): number {
  sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
  return inDatabase(sandbox, (db) => {
    const card = createCard(db, {
      projectId: ensureProject(db, sandbox.project).id,
      title: 'Report',
      createdBy: 'user',
    });
    attachSessionToCard(db, 's1', card.id);
    return card.id;
  });
}

function giveSessionABot(sandbox: Sandbox): void {
  inDatabase(sandbox, (db) => {
    addTelegramBot(db, {
      telegramBotId: '7000000001',
      username: 'tabline_bot',
      token: 'bot-token',
    });
    bindTelegramBot(db, '7000000001', 's1');
  });
  const folder = join(sandbox.home, 'telegram', 'bots', '7000000001');
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'access.json'),
    JSON.stringify({ dmPolicy: 'allowlist', allowFrom: [ownerChatId], groups: {} }),
  );
}

function fileIn(sandbox: Sandbox, name: string, content = 'numbers'): string {
  const path = join(sandbox.project, name);
  writeFileSync(path, content);
  return path;
}

async function share(
  sandbox: Sandbox,
  args: readonly string[],
  botApi: FakeBotApi | null = null,
  sessionId: string | null = 's1',
) {
  return sandbox.start(['share', ...args], {
    env: {
      ...(sessionId === null ? {} : { TABLINE_SESSION_ID: sessionId }),
      ...(botApi === null ? {} : { TABLINE_TELEGRAM_BOT_API_URL: botApi.url }),
    },
  }).finished;
}

describe('tabline share', () => {
  it('offers the file under its title, notes a named link on the card and sends it by the session bot', async () => {
    const sandbox = createSandbox();
    const cardId = sessionOnCard(sandbox);
    giveSessionABot(sandbox);
    const botApi = await startFakeBotApi();
    const path = fileIn(sandbox, 'q3.pdf', 'quarter three');
    const result = await share(sandbox, [path, 'Quarterly', 'report'], botApi);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const [file] = inDatabase(sandbox, (db) => sessionFilesOf(db, 's1'));
    expect(file).toMatchObject({ path, title: 'Quarterly report' });
    expect(file?.offeredAt).not.toBeNull();
    const notes = inDatabase(sandbox, (db) => listNotes(db, cardId));
    expect(notes.map((note) => [note.author, note.body])).toEqual([
      ['s1', sharedFileNoteBody('Quarterly report', file?.id ?? 0)],
    ]);
    expect(botApi.calls).toEqual([
      {
        token: 'bot-token',
        method: 'sendDocument',
        fields: { chat_id: ownerChatId, caption: 'Quarterly report' },
        document: { name: 'q3.pdf', content: 'quarter three' },
      },
    ]);
    expect(result.stdout).toBe(
      `Shared q3.pdf as "Quarterly report" on card #${String(cardId)}\nWrite q3.pdf in your reply: the board makes it a link that opens the file\nSent it to Telegram\n`,
    );
  });

  it('names the link and the caption after the file when no title is given', async () => {
    const sandbox = createSandbox();
    const cardId = sessionOnCard(sandbox);
    giveSessionABot(sandbox);
    const botApi = await startFakeBotApi();
    fileIn(sandbox, 'notes.txt');
    const result = await share(sandbox, ['notes.txt'], botApi);
    expect(result.status).toBe(0);
    const [file] = inDatabase(sandbox, (db) => sessionFilesOf(db, 's1'));
    expect(file).toMatchObject({ path: join(sandbox.project, 'notes.txt'), title: null });
    expect(inDatabase(sandbox, (db) => listNotes(db, cardId)).map((note) => note.body)).toEqual([
      sharedFileNoteBody('notes.txt', file?.id ?? 0),
    ]);
    expect(botApi.calls.map((call) => call.fields['caption'])).toEqual(['notes.txt']);
  });

  it('notes a file once while sharing it again under the same title, yet sends it every time', async () => {
    const sandbox = createSandbox();
    const cardId = sessionOnCard(sandbox);
    giveSessionABot(sandbox);
    const botApi = await startFakeBotApi();
    const path = fileIn(sandbox, 'q3.pdf');
    await share(sandbox, [path, 'Q3'], botApi);
    await share(sandbox, [path, 'Q3'], botApi);
    fileIn(sandbox, 'plain.txt');
    await share(sandbox, ['plain.txt'], botApi);
    await share(sandbox, ['plain.txt'], botApi);
    const files = inDatabase(sandbox, (db) => sessionFilesOf(db, 's1'));
    const idOf = (name: string) => files.find((file) => file.path.endsWith(name))?.id ?? 0;
    expect(inDatabase(sandbox, (db) => listNotes(db, cardId)).map((note) => note.body)).toEqual([
      sharedFileNoteBody('Q3', idOf('q3.pdf')),
      sharedFileNoteBody('plain.txt', idOf('plain.txt')),
    ]);
    expect(botApi.calls.map((call) => call.fields['caption'])).toEqual([
      'Q3',
      'Q3',
      'plain.txt',
      'plain.txt',
    ]);
  });

  it('notes a file written earlier when it is first shared, and again when its title changes', async () => {
    const sandbox = createSandbox();
    const cardId = sessionOnCard(sandbox);
    const path = fileIn(sandbox, 'draft.md');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', {
      overrides: { tool_name: 'Write', tool_input: { file_path: path } },
    });
    await share(sandbox, [path]);
    await share(sandbox, [path, 'Final draft']);
    await share(sandbox, [path, 'Final draft']);
    const [file] = inDatabase(sandbox, (db) => sessionFilesOf(db, 's1'));
    expect(inDatabase(sandbox, (db) => listNotes(db, cardId)).map((note) => note.body)).toEqual([
      sharedFileNoteBody('draft.md', file?.id ?? 0),
      sharedFileNoteBody('Final draft', file?.id ?? 0),
    ]);
  });

  it('tells the chat a file over 50 MB is too large for a bot instead of sending it', async () => {
    const sandbox = createSandbox();
    sessionOnCard(sandbox);
    giveSessionABot(sandbox);
    const botApi = await startFakeBotApi();
    const path = fileIn(sandbox, 'dump.bin', '');
    truncateSync(path, bigFileBytes);
    const result = await share(sandbox, [path, 'Memory dump'], botApi);
    expect(result.status).toBe(0);
    expect(botApi.calls.map((call) => call.method)).toEqual(['sendMessage']);
    expect(botApi.calls[0]?.fields).toEqual({
      chat_id: ownerChatId,
      text: '"Memory dump" is 60.0 MB, more than the 50 MB a Telegram bot can send. Download it from the card on the board.',
    });
    expect(result.stdout).toContain(
      'Not sent to Telegram: it is 60.0 MB, more than the 50 MB a Telegram bot can send',
    );
  });

  it('still offers the file when Telegram refuses it, and says why it was not sent', async () => {
    const sandbox = createSandbox();
    sessionOnCard(sandbox);
    giveSessionABot(sandbox);
    const refusing: BotApiAnswer = () => ({
      status: 403,
      body: { ok: false, description: 'Forbidden: bot was blocked by the user' },
    });
    const botApi = await startFakeBotApi(refusing);
    const result = await share(sandbox, [fileIn(sandbox, 'a.txt')], botApi);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Not sent to Telegram: Forbidden: bot was blocked by the user');
    expect(inDatabase(sandbox, (db) => sessionFilesOf(db, 's1'))).toHaveLength(1);
  });

  it('shares without Telegram when the session has no bot', async () => {
    const sandbox = createSandbox();
    const cardId = sessionOnCard(sandbox);
    const botApi = await startFakeBotApi();
    const result = await share(sandbox, [fileIn(sandbox, 'a.txt')], botApi);
    expect(result.stdout).toBe(
      `Shared a.txt on card #${String(cardId)}\nWrite a.txt in your reply: the board makes it a link that opens the file\n`,
    );
    expect(botApi.calls).toEqual([]);
  });

  it('offers the file of a session without a card and says no note was added', async () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    const result = await share(sandbox, [fileIn(sandbox, 'a.txt')]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      'Shared a.txt; the session has no card, so no note was added\nWrite a.txt in your reply: the board makes it a link that opens the file\n',
    );
    expect(inDatabase(sandbox, (db) => sessionFilesOf(db, 's1'))).toHaveLength(1);
  });

  it('refuses a missing file, a folder and a shell outside a tracked session', async () => {
    const sandbox = createSandbox();
    sessionOnCard(sandbox);
    const missing = await share(sandbox, ['missing.txt']);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toBe(
      `tabline: ${join(sandbox.project, 'missing.txt')} is not a file this session can read\n`,
    );
    expect((await share(sandbox, [sandbox.project])).status).toBe(1);
    const outside = await share(sandbox, [fileIn(sandbox, 'a.txt')], null, null);
    expect(outside.status).toBe(1);
    expect(outside.stderr).toContain('TABLINE_SESSION_ID is not set');
    expect((await share(sandbox, [])).stderr).toContain('Usage: tabline share');
  });

  it('lists the files of the session with the offered ones marked', async () => {
    const sandbox = createSandbox();
    sessionOnCard(sandbox);
    const path = fileIn(sandbox, 'report.pdf');
    await share(sandbox, [path, 'Report']);
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', {
      overrides: { tool_name: 'Write', tool_input: { file_path: join(sandbox.project, 'b.md') } },
    });
    const result = await share(sandbox, ['--list']);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${join(sandbox.project, 'b.md')}\n${path} (shared as "Report")\n`);
  });
});
