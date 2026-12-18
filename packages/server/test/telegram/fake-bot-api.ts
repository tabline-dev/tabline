import type { BotMenuCommand } from '@tracker/core';
import type { BotApi, BotUpdate } from '../../src/telegram/bot-api.ts';

export interface SentMessage {
  readonly token: string;
  readonly chatId: string;
  readonly text: string;
}

export interface FakeBotApi extends BotApi {
  readonly events: string[];
  readonly sent: SentMessage[];
  readonly pollWaits: number[];
  readonly menus: Map<string, readonly BotMenuCommand[]>;
  readonly menuFailures: Map<string, Error>;
  readonly queueUpdate: (token: string, text: string) => void;
  readonly waitingUpdates: (token: string) => readonly BotUpdate[];
  sendFailure: Error | null;
  updatesFailure: Error | null;
  beforeUpdates: ((call: number) => void) | null;
}

function updatesFrom(waiting: readonly BotUpdate[], offset: number | null): BotUpdate[] {
  if (offset === null) return [...waiting];
  if (offset < 0) return waiting.slice(offset);
  return waiting.filter((update) => update.updateId >= offset);
}

export function fakeBotApi(): FakeBotApi {
  const waiting = new Map<string, BotUpdate[]>();
  const pollers = new Set<() => void>();
  let lastUpdateId = 100;
  let updatesCalls = 0;
  const fake: FakeBotApi = {
    events: [],
    sent: [],
    pollWaits: [],
    menus: new Map(),
    menuFailures: new Map(),
    sendFailure: null,
    updatesFailure: null,
    beforeUpdates: null,
    queueUpdate: (token, text) => {
      lastUpdateId += 1;
      waiting.set(token, [...(waiting.get(token) ?? []), { updateId: lastUpdateId, text }]);
      for (const wake of pollers) wake();
    },
    waitingUpdates: (token) => waiting.get(token) ?? [],
    sendMessage: (token, chatId, text) => {
      fake.events.push(`sendMessage ${chatId}`);
      if (fake.sendFailure !== null) return Promise.reject(fake.sendFailure);
      fake.sent.push({ token, chatId, text });
      return Promise.resolve();
    },
    getPrivateChatCommands: (token) => {
      fake.events.push('getMyCommands');
      const failure = fake.menuFailures.get(token);
      if (failure !== undefined) return Promise.reject(failure);
      return Promise.resolve(fake.menus.get(token) ?? []);
    },
    setPrivateChatCommands: (token, commands) => {
      fake.events.push('setMyCommands');
      fake.menus.set(token, commands);
      return Promise.resolve();
    },
    sendDocument: () => Promise.reject(new Error('Tests send no documents')),
    getUpdates: async (token, offset, waitSeconds) => {
      updatesCalls += 1;
      fake.beforeUpdates?.(updatesCalls);
      fake.events.push(`getUpdates ${offset === null ? 'from the start' : String(offset)}`);
      fake.pollWaits.push(waitSeconds);
      if (fake.updatesFailure !== null) throw fake.updatesFailure;
      const answer = () => {
        const kept = updatesFrom(waiting.get(token) ?? [], offset);
        waiting.set(token, kept);
        return [...kept];
      };
      if (answer().length > 0 || waitSeconds <= 0) return answer();
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          pollers.delete(wake);
          resolve();
        };
        const timer = setTimeout(wake, waitSeconds * 1000);
        pollers.add(wake);
      });
      return answer();
    },
  };
  return fake;
}
