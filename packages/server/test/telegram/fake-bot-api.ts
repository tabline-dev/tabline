import type { BotApi, BotUpdate } from '../../src/telegram/bot-api.ts';

export interface SentMessage {
  readonly token: string;
  readonly chatId: string;
  readonly text: string;
}

export interface FakeBotApi extends BotApi {
  readonly events: string[];
  readonly sent: SentMessage[];
  readonly queueUpdate: (token: string, text: string) => void;
  readonly waitingUpdates: (token: string) => readonly BotUpdate[];
  sendFailure: Error | null;
  updatesFailure: Error | null;
}

export function fakeBotApi(): FakeBotApi {
  const waiting = new Map<string, BotUpdate[]>();
  let lastUpdateId = 100;
  const fake: FakeBotApi = {
    events: [],
    sent: [],
    sendFailure: null,
    updatesFailure: null,
    queueUpdate: (token, text) => {
      lastUpdateId += 1;
      waiting.set(token, [...(waiting.get(token) ?? []), { updateId: lastUpdateId, text }]);
    },
    waitingUpdates: (token) => waiting.get(token) ?? [],
    sendMessage: (token, chatId, text) => {
      fake.events.push(`sendMessage ${chatId}`);
      if (fake.sendFailure !== null) return Promise.reject(fake.sendFailure);
      fake.sent.push({ token, chatId, text });
      return Promise.resolve();
    },
    sendDocument: () => Promise.reject(new Error('Tests send no documents')),
    getUpdates: (token, offset) => {
      fake.events.push(`getUpdates ${offset === null ? 'from the start' : String(offset)}`);
      if (fake.updatesFailure !== null) return Promise.reject(fake.updatesFailure);
      const kept = (waiting.get(token) ?? []).filter(
        (update) => offset === null || update.updateId >= offset,
      );
      waiting.set(token, kept);
      return Promise.resolve([...kept]);
    },
  };
  return fake;
}
