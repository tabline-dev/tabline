import type { TelegramAccountSummary } from '@tracker/core';
import type { BotFather } from './bot-father.ts';

export interface TelegramCredentials {
  readonly apiId: number;
  readonly apiHash: string;
}

export interface TelegramConnection {
  readonly sendCode: (phone: string) => Promise<string>;
  readonly signIn: (
    phone: string,
    phoneCodeHash: string,
    code: string,
  ) => Promise<TelegramAccountSummary | 'password-needed'>;
  readonly checkPassword: (password: string) => Promise<TelegramAccountSummary>;
  readonly currentUser: () => Promise<TelegramAccountSummary>;
  readonly logOut: () => Promise<void>;
  readonly savedSession: () => string;
  readonly startBot: (username: string, startParam: string) => Promise<void>;
  readonly botFather: () => BotFather;
  readonly close: () => Promise<void>;
}

export type TelegramConnector = (
  credentials: TelegramCredentials,
  session: string,
  proxy: URL | null,
) => Promise<TelegramConnection>;
