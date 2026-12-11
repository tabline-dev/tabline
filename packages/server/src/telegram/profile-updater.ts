import type { DatabaseSync } from 'node:sqlite';
import {
  appliedProfileHashes,
  BotFatherBusy,
  type BotProfileFailure,
  type BotProfilePart,
  type BotProfileQueue,
  botProfileParts,
  listTelegramBots,
  recordAppliedProfileHash,
  recordTelegramBotName,
  type TelegramBot,
  TelegramSignedOut,
  telegramBotProfile,
} from '@tracker/core';
import type { BotFather } from './bot-father.ts';
import type { BotFatherWork, BotProfileHooks } from './bot-pool.ts';
import { desiredPart, hashesOfNewBot, hashOf, renderBotName } from './bot-profile.ts';

export interface ProfileUpdaterOptions {
  readonly db: DatabaseSync;
  readonly home: string;
  readonly run: BotFatherWork;
  readonly busyUntil: () => number | null;
  readonly isReady: () => boolean;
  readonly sessionNameOf: (sessionId: string) => string | null;
  readonly logFailure: (error: unknown) => void;
  readonly now?: () => number;
  readonly nameCheckMs?: number;
}

export const defaultNameCheckMs = 60_000;
export const titleSteadyMs = 120_000;

export interface ProfileUpdater {
  readonly queueBot: (bot: TelegramBot, parts?: readonly BotProfilePart[]) => void;
  readonly recheckAll: () => void;
  readonly checkNames: () => void;
  readonly status: () => BotProfileQueue;
  readonly settled: () => Promise<void>;
  readonly close: () => void;
}

interface PendingPart {
  readonly botId: number;
  readonly part: BotProfilePart;
}

const partsAfterName = botProfileParts.filter((part) => part !== 'name');

export function createProfileUpdater(options: ProfileUpdaterOptions): ProfileUpdater {
  const { db, home } = options;
  const now = options.now ?? Date.now;
  const pending = new Map<string, PendingPart>();
  const failures = new Map<number, BotProfileFailure>();
  let working: Promise<void> | null = null;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  const nameSightings = new Map<number, { readonly hash: string; readonly since: number }>();

  const desiredFor = (bot: TelegramBot, part: BotProfilePart) =>
    desiredPart(
      home,
      telegramBotProfile(db),
      part,
      bot.sessionId === null ? null : options.sessionNameOf(bot.sessionId),
    );

  const differs = (bot: TelegramBot, part: BotProfilePart) => {
    const desired = desiredFor(bot, part);
    return desired !== null && desired.hash !== appliedProfileHashes(db, bot.id)[part];
  };

  const recordAppliedName = (bot: TelegramBot) => {
    const sessionName = bot.sessionId === null ? null : options.sessionNameOf(bot.sessionId);
    if (sessionName === null) return;
    recordTelegramBotName(
      db,
      bot.id,
      renderBotName(telegramBotProfile(db).nameTemplate, sessionName),
    );
  };

  const botWithId = (botId: number) => listTelegramBots(db).find((bot) => bot.id === botId) ?? null;

  const applyNext = async (): Promise<'next' | 'wait' | 'stop'> => {
    const [key, item] = pending.entries().next().value ?? [];
    if (key === undefined || item === undefined) return 'stop';
    const bot = botWithId(item.botId);
    const desired = bot === null ? null : desiredFor(bot, item.part);
    if (bot === null || desired === null || !differs(bot, item.part)) {
      pending.delete(key);
      return 'next';
    }
    try {
      await options.run((botFather: BotFather) => desired.apply(botFather, bot.username));
      recordAppliedProfileHash(db, bot.id, item.part, desired.hash);
      if (item.part === 'name') recordAppliedName(bot);
      pending.delete(key);
      failures.delete(bot.id);
      return 'next';
    } catch (error) {
      if (error instanceof BotFatherBusy && options.busyUntil() !== null) return 'wait';
      if (error instanceof TelegramSignedOut) {
        pending.clear();
        return 'stop';
      }
      pending.delete(key);
      failures.set(bot.id, {
        username: bot.username,
        reason: error instanceof Error ? error.message : String(error),
      });
      options.logFailure(error);
      return 'next';
    }
  };

  const waitForBotFather = (until: number) => {
    clearTimeout(timer);
    timer = setTimeout(kick, Math.max(until - now(), 0));
    timer.unref();
  };

  const work = async () => {
    while (pending.size > 0 && !closed) {
      const busy = options.busyUntil();
      if (busy !== null && busy > now()) {
        waitForBotFather(busy);
        return;
      }
      if (!options.isReady()) {
        pending.clear();
        return;
      }
      const step = await applyNext();
      if (step === 'stop') return;
      if (step === 'wait') {
        waitForBotFather(options.busyUntil() ?? now());
        return;
      }
    }
  };

  function kick(): void {
    if (closed || working !== null) return;
    working = work()
      .catch(options.logFailure)
      .finally(() => {
        working = null;
      });
  }

  const queueBot = (bot: TelegramBot, parts: readonly BotProfilePart[] = botProfileParts) => {
    for (const part of parts) {
      if (differs(bot, part)) pending.set(`${String(bot.id)}:${part}`, { botId: bot.id, part });
    }
    kick();
  };

  const checkNames = () => {
    if (closed || !options.isReady()) return;
    for (const bot of listTelegramBots(db)) {
      const desired = bot.sessionId === null ? null : desiredFor(bot, 'name');
      if (desired === null) {
        nameSightings.delete(bot.id);
        continue;
      }
      const seen = nameSightings.get(bot.id);
      if (seen?.hash !== desired.hash) {
        nameSightings.set(bot.id, { hash: desired.hash, since: now() });
        continue;
      }
      if (now() - seen.since >= titleSteadyMs) queueBot(bot, ['name']);
    }
  };

  const nameTimer = setInterval(checkNames, options.nameCheckMs ?? defaultNameCheckMs);
  nameTimer.unref();

  return {
    queueBot,
    checkNames,
    recheckAll: () => {
      if (!options.isReady()) return;
      for (const bot of listTelegramBots(db)) queueBot(bot);
    },
    status: () => {
      const bots = new Set([...pending.values()].map((item) => item.botId)).size;
      const busy = options.busyUntil();
      const waiting = bots > 0 && busy !== null && busy > now();
      return {
        state: bots === 0 ? 'up-to-date' : waiting ? 'waiting' : 'updating',
        bots,
        waitSeconds: waiting ? Math.ceil((busy - now()) / 1000) : null,
        failures: [...failures.values()],
      };
    },
    settled: async () => {
      while (working !== null) await working;
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
      clearInterval(nameTimer);
    },
  };
}

export function profileHooksOf(db: DatabaseSync, updater: () => ProfileUpdater): BotProfileHooks {
  return {
    nameFor: (displayName) => renderBotName(telegramBotProfile(db).nameTemplate, displayName),
    isNamed: (bot, name) => appliedProfileHashes(db, bot.id).name === hashOf(name),
    onCreated: (bot, name) => {
      recordTelegramBotName(db, bot.id, name);
      for (const [part, hash] of Object.entries(hashesOfNewBot(name))) {
        recordAppliedProfileHash(db, bot.id, part as BotProfilePart, hash);
      }
    },
    onNamed: (bot, name) => {
      recordAppliedProfileHash(db, bot.id, 'name', hashOf(name));
      recordTelegramBotName(db, bot.id, name);
    },
    onGiven: (bot) => {
      updater().queueBot(bot, partsAfterName);
    },
  };
}
