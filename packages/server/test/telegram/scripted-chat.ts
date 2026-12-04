import { expect } from 'vitest';
import type { BotFatherChat } from '../../src/telegram/bot-father.ts';

export interface ScriptedTurn {
  readonly expectSent: string;
  readonly reply: string | Error;
}

export interface ScriptedChat extends BotFatherChat {
  readonly sent: string[];
  readonly replyWaits: number[];
}

export function scriptedChat(turns: readonly ScriptedTurn[]): ScriptedChat {
  const remaining = [...turns];
  const sent: string[] = [];
  const replyWaits: number[] = [];
  let pendingReply: string | Error | null = null;
  const take = (message: string) => {
    sent.push(message);
    const turn = remaining.shift();
    expect(turn, `nothing scripted after sending ${message}`).toBeDefined();
    expect(message).toBe(turn?.expectSent);
    pendingReply = turn?.reply ?? null;
  };
  return {
    sent,
    replyWaits,
    send: (text) => {
      take(text);
      return Promise.resolve();
    },
    sendPhoto: (path) => {
      take(`photo:${path}`);
      return Promise.resolve();
    },
    nextReply: (waitMs) => {
      replyWaits.push(waitMs);
      const reply = pendingReply;
      pendingReply = null;
      if (reply === null) return Promise.reject(new Error('BotFather was not asked anything'));
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
    },
  };
}
