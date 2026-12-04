import { BotFatherSilent } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  type BotFatherMessages,
  type ChatMessage,
  polledBotFatherChat,
} from '../../src/telegram/teleproto-bot-father.ts';

interface FakeChat extends BotFatherMessages {
  readonly history: ChatMessage[];
  readonly reply: (text: string) => void;
  readonly askedAfter: number[];
}

function fakeChat(): FakeChat {
  const history: ChatMessage[] = [];
  const askedAfter: number[] = [];
  const append = (out: boolean, text: string): number => {
    const id = history.length + 100;
    history.push({ id, out, text });
    return id;
  };
  return {
    history,
    askedAfter,
    reply: (text) => {
      append(false, text);
    },
    sendText: (text) => Promise.resolve(append(true, text)),
    sendPhoto: (imagePath) => Promise.resolve(append(true, `photo ${imagePath}`)),
    messagesAfter: (messageId) => {
      askedAfter.push(messageId);
      return Promise.resolve(history.filter((message) => message.id > messageId).toReversed());
    },
  };
}

describe('polled BotFather chat', () => {
  it('takes the first reply after the message it sent, oldest first', async () => {
    const messages = fakeChat();
    const chat = polledBotFatherChat(messages, 1);
    await chat.send('/newbot');
    messages.reply('Alright, a new bot.');
    messages.reply('A second message.');
    expect(await chat.nextReply(50)).toBe('Alright, a new bot.');
    expect(await chat.nextReply(50)).toBe('A second message.');
    expect(messages.askedAfter).toEqual([100, 101]);
  });

  it('never reads its own message back as the reply', async () => {
    const messages = fakeChat();
    const chat = polledBotFatherChat(messages, 1);
    await chat.send('/newbot');
    await expect(chat.nextReply(20)).rejects.toThrow(BotFatherSilent);
  });

  it('skips a late answer to an earlier step once the next message is sent', async () => {
    const messages = fakeChat();
    const chat = polledBotFatherChat(messages, 1);
    await chat.send('/cancel');
    messages.reply('Late answer to an earlier step');
    await chat.send('/setname');
    messages.reply('Choose a bot to change name.');
    expect(await chat.nextReply(50)).toBe('Choose a bot to change name.');
  });

  it('waits for a reply that arrives while it polls', async () => {
    const messages = fakeChat();
    const chat = polledBotFatherChat(messages, 1);
    await chat.sendPhoto('/tmp/avatar.png');
    setTimeout(() => {
      messages.reply('Success! Profile photo updated.');
    }, 10);
    expect(await chat.nextReply(1000)).toBe('Success! Profile photo updated.');
  });

  it('gives up with BotFatherSilent after the wait', async () => {
    const messages = fakeChat();
    const chat = polledBotFatherChat(messages, 5);
    await chat.send('/newbot');
    const started = Date.now();
    await expect(chat.nextReply(30)).rejects.toMatchObject({
      name: 'BotFatherSilent',
      waitedMs: 30,
    });
    expect(Date.now() - started).toBeLessThan(500);
  });
});
