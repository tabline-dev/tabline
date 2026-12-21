import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import {
  addTelegramBot,
  BotFatherBusy,
  BotFatherRefused,
  BotFatherSilent,
  BotLimitReached,
  bindTelegramBot,
  cancelTelegramBotReservation,
  countTelegramBots,
  freeTelegramBots,
  reserveTelegramBot,
  type TelegramBot,
  TelegramSignedOut,
  TelegramUnreachable,
  telegramBotChatOpened,
  telegramBotFolder,
  telegramBotOfSession,
} from '@tracker/core';
import type { BotLaunchStage } from '@tracker/core/types';
import type { StoredTelegramAccount } from './account-file.ts';
import type { BotFather } from './bot-father.ts';
import { writeBotFolder } from './bot-folder.ts';

export type BotFatherWork = <T>(work: (botFather: BotFather) => Promise<T>) => Promise<T>;

export type UrgentBotFatherWork = <T>(
  work: (botFather: BotFather) => Promise<T>,
  urgency?: 'urgent' | 'in-turn',
) => Promise<T>;

export interface BotPoolWaits {
  readonly createMs: number;
  readonly renameMs: number;
  readonly limitBackoffMs: number;
}

export const defaultBotPoolWaits: BotPoolWaits = {
  createMs: 60_000,
  renameMs: 15_000,
  limitBackoffMs: 600_000,
};

export const botFatherBotLimit = 20;
const botNameLength = 64;
const usernameRetries = 3;
const spareBotName = 'Claude Code session';
const closeWaitMs = 3000;

export interface BotProfileHooks {
  readonly nameFor: (displayName: string) => string;
  readonly isNamed: (bot: TelegramBot, name: string) => boolean;
  readonly onCreated: (bot: TelegramBot, name: string) => void;
  readonly onNamed: (bot: TelegramBot, name: string) => void;
  readonly onGiven: (bot: TelegramBot) => void;
}

const plainNames: BotProfileHooks = {
  nameFor: (displayName) => botNameOf(displayName),
  isNamed: () => false,
  onCreated: () => undefined,
  onNamed: () => undefined,
  onGiven: () => undefined,
};

export interface BotPoolOptions {
  readonly db: DatabaseSync;
  readonly home: string;
  readonly account: () => StoredTelegramAccount | null;
  readonly storedUserId: () => string | null;
  readonly withBotFather: BotFatherWork;
  readonly logFailure: (error: unknown) => void;
  readonly waits?: BotPoolWaits;
  readonly now?: () => number;
  readonly newUsername?: () => string;
  readonly profile?: BotProfileHooks;
  readonly openChat?: (bot: TelegramBot) => Promise<void>;
  readonly reclaim?: BotReclaim;
}

export interface ReclaimedBot {
  readonly bot: TelegramBot;
  readonly holderName: string;
}

export type BotReclaim = (
  requesterSessionId: string | null,
  claim: (bot: TelegramBot) => void,
) => Promise<ReclaimedBot | null>;

export type BotGiving =
  | {
      readonly kind: 'given';
      readonly bot: TelegramBot;
      readonly stateDir: string;
      readonly chatOpened: Promise<void>;
      readonly notice?: string;
    }
  | { readonly kind: 'none' }
  | { readonly kind: 'failed'; readonly notice: string };

export type BotStageReport = (stage: BotLaunchStage) => void;

export interface BotPool {
  readonly reserveForLaunch: (
    launchName: string,
    displayName: string,
    reportStage?: BotStageReport,
  ) => Promise<BotGiving>;
  readonly giveToSession: (sessionId: string, displayName: string) => Promise<BotGiving>;
  readonly cancelReservation: (bot: TelegramBot) => void;
  readonly createSpare: () => Promise<TelegramBot>;
  readonly openChatOf: (bot: TelegramBot) => Promise<void>;
  readonly isReady: () => boolean;
  readonly runBotFather: UrgentBotFatherWork;
  readonly busyUntil: () => number | null;
  readonly stateDirOfSession: (sessionId: string) => string | null;
  readonly keepSpare: () => void;
  readonly settled: () => Promise<void>;
  readonly close: () => Promise<void>;
}

interface CreationBlock {
  readonly until: number;
  readonly error: unknown;
  readonly botCount: number | null;
}

type Urgency = 'urgent' | 'in-turn';

interface QueuedConversation {
  readonly urgency: Urgency;
  readonly start: () => void;
}

interface Creation {
  readonly name: string;
  readonly created: Promise<TelegramBot>;
}

type FoundBot =
  | {
      readonly kind: 'found';
      readonly bot: TelegramBot;
      readonly named: boolean;
      readonly createdHere: boolean;
    }
  | { readonly kind: 'missing'; readonly reason: string; readonly reclaimable: boolean };

type ChatOpening = 'before-giving' | 'after-giving';

type Waited<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'timeout' };

export function randomBotUsername(): string {
  return `tabline_${randomBytes(4).toString('hex')}_bot`;
}

export function botNameOf(displayName: string): string {
  const name = Array.from(displayName.trim()).slice(0, botNameLength).join('');
  return name === '' ? spareBotName : name;
}

export function createBotPool(options: BotPoolOptions): BotPool {
  const { db, home } = options;
  const waits = options.waits ?? defaultBotPoolWaits;
  const now = options.now ?? Date.now;
  const newUsername = options.newUsername ?? randomBotUsername;
  const profile = options.profile ?? plainNames;
  const openChat = (bot: TelegramBot) =>
    (options.openChat?.(bot) ?? Promise.resolve()).catch(options.logFailure);
  const waiting: QueuedConversation[] = [];
  let talking = false;
  let drained: Promise<void> = Promise.resolve();
  let markDrained: (() => void) | null = null;
  let creation: Creation | null = null;
  let busyBlock: CreationBlock | null = null;
  let limitBlock: CreationBlock | null = null;
  let spareCheck: Promise<void> = Promise.resolve();
  let reclaiming: Promise<unknown> = Promise.resolve();
  const afterGiving = new Set<Promise<void>>();
  let closed = false;

  const startNext = () => {
    if (talking) return;
    const next = waiting.shift();
    if (next === undefined) {
      markDrained?.();
      markDrained = null;
      return;
    }
    talking = true;
    next.start();
  };

  const withBotFather = <T>(
    work: (botFather: BotFather) => Promise<T>,
    urgency: Urgency = 'in-turn',
  ): Promise<T> => {
    if (markDrained === null) {
      drained = new Promise((resolve) => {
        markDrained = resolve;
      });
    }
    return new Promise<T>((resolve, reject) => {
      const conversation: QueuedConversation = {
        urgency,
        start: () => {
          const talk = closed
            ? Promise.reject(new TelegramSignedOut())
            : options.withBotFather(work);
          void talk.then(resolve, reject).finally(() => {
            talking = false;
            startNext();
          });
        },
      };
      const firstInTurn = waiting.findIndex((queued) => queued.urgency === 'in-turn');
      if (urgency === 'urgent' && firstInTurn !== -1) waiting.splice(firstInTurn, 0, conversation);
      else waiting.push(conversation);
      startNext();
    });
  };

  const firstFree = () => freeTelegramBots(db)[0] ?? null;

  const activeBusy = () => {
    if (busyBlock !== null && now() >= busyBlock.until) busyBlock = null;
    return busyBlock;
  };

  const activeLimit = () => {
    if (limitBlock === null) return null;
    if (now() >= limitBlock.until || countTelegramBots(db) !== limitBlock.botCount) {
      limitBlock = null;
    }
    return limitBlock;
  };

  const blockingError = (): unknown => {
    const busy = activeBusy();
    if (busy !== null) return new BotFatherBusy(Math.ceil((busy.until - now()) / 1000));
    return activeLimit()?.error ?? null;
  };

  const noteBusy = (error: BotFatherBusy) => {
    const until = now() + Math.max(error.retryAfterSeconds, 1) * 1000;
    if (busyBlock === null || busyBlock.until < until) {
      busyBlock = { until, error, botCount: null };
    }
  };

  const noteCreationFailure = (error: unknown) => {
    if (error instanceof BotFatherBusy) noteBusy(error);
    else if (error instanceof BotLimitReached) {
      limitBlock = { until: now() + waits.limitBackoffMs, error, botCount: countTelegramBots(db) };
    }
    options.logFailure(error);
  };

  const createBot = (name: string) =>
    withBotFather(async (botFather) => {
      for (let retry = 0; ; retry += 1) {
        const username = newUsername();
        try {
          const created = await botFather.createBot(name, username);
          const bot = addTelegramBot(db, {
            telegramBotId: created.botId,
            username,
            token: created.token,
          });
          profile.onCreated(bot, name);
          return bot;
        } catch (error) {
          if (retry < usernameRetries && isUsernameTaken(error)) continue;
          throw error;
        }
      }
    });

  const startCreation = (name: string): Creation => {
    if (creation !== null) return creation;
    const started: Creation = {
      name,
      created: createBot(name).finally(() => {
        if (creation === started) creation = null;
      }),
    };
    creation = started;
    started.created.catch(noteCreationFailure);
    return started;
  };

  const spareIsMissing = () =>
    creation === null && firstFree() === null && blockingError() === null;

  const keepSpare = () => {
    if (closed) return;
    spareCheck = spareCheck.then(async () => {
      if (!spareIsMissing() || options.account() === null) return;
      await startCreation(spareBotName).created.catch(() => undefined);
    });
  };

  const createSpare = async () => {
    while (creation !== null) await creation.created.catch(() => undefined);
    if (closed || options.account() === null) throw new TelegramSignedOut();
    const blocked = blockingError();
    if (blocked !== null) throw blocked instanceof Error ? blocked : new BotLimitReached();
    return await startCreation(spareBotName).created;
  };

  const runBotFather = <T>(
    work: (botFather: BotFather) => Promise<T>,
    urgency: Urgency = 'in-turn',
  ): Promise<T> =>
    withBotFather(work, urgency).catch((error: unknown) => {
      if (error instanceof BotFatherBusy) noteBusy(error);
      throw error;
    });

  const busyUntil = () => activeBusy()?.until ?? null;

  const rename = async (bot: TelegramBot, name: string) => {
    const renaming = runBotFather(
      (botFather) => botFather.setName(bot.username, name),
      'urgent',
    ).then(() => {
      profile.onNamed(bot, name);
    });
    renaming.catch(options.logFailure);
    await waitWithin(renaming, waits.renameMs);
  };

  const reclaimFor = (
    requesterSessionId: string | null,
    claim: (bot: TelegramBot) => void,
  ): Promise<ReclaimedBot | null> => {
    const { reclaim } = options;
    if (reclaim === undefined) return Promise.resolve(null);
    const turn = reclaiming.then(() =>
      reclaim(requesterSessionId, claim).catch((error: unknown) => {
        options.logFailure(error);
        return null;
      }),
    );
    reclaiming = turn;
    return turn;
  };

  const claimFreeOrNewBot = async (
    claim: (bot: TelegramBot) => void,
    name: string,
    reportStage: BotStageReport,
  ): Promise<FoundBot> => {
    const deadline = now() + waits.createMs;
    for (;;) {
      const free = firstFree();
      if (free !== null) {
        claim(free);
        return { kind: 'found', bot: free, named: false, createdHere: false };
      }
      const blocked = blockingError();
      if (blocked !== null)
        return { kind: 'missing', reason: reasonOf(blocked), reclaimable: true };
      const pending = startCreation(name);
      reportStage('bot-father');
      const waited = await waitWithin(pending.created, deadline - now());
      if (waited.kind === 'timeout') {
        return {
          kind: 'missing',
          reason: `BotFather did not create one within ${secondsOf(waits.createMs)}`,
          reclaimable: true,
        };
      }
      if (waited.kind === 'failed') {
        const signedOut = options.account() === null;
        return {
          kind: 'missing',
          reason: reasonOf(signedOut ? new TelegramSignedOut() : waited.error),
          reclaimable: !signedOut,
        };
      }
      const bot = firstFree();
      if (bot !== null) {
        claim(bot);
        const createdHere = bot.id === waited.value.id;
        return { kind: 'found', bot, named: createdHere && pending.name === name, createdHere };
      }
    }
  };

  const runAfterGiving = (work: Promise<void>) => {
    const running = work.catch(options.logFailure).finally(() => {
      afterGiving.delete(running);
    });
    afterGiving.add(running);
  };

  const finishGiving = async (bot: TelegramBot, name: string, named: boolean) => {
    if (!named && !profile.isNamed(bot, name)) await rename(bot, name);
    profile.onGiven(bot);
    keepSpare();
  };

  const allAfterGiving = async () => {
    while (afterGiving.size > 0) await Promise.all(afterGiving);
  };

  const give = async (
    claim: (bot: TelegramBot) => void,
    displayName: string,
    reportAnyStage: BotStageReport,
    requesterSessionId: string | null,
    chatOpening: ChatOpening,
  ): Promise<BotGiving> => {
    const reportStage = reportingEachStageOnce(reportAnyStage);
    const account = options.account();
    if (account === null) return { kind: 'none' };
    reportStage('telegram');
    const name = profile.nameFor(displayName);
    const found = await claimFreeOrNewBot(claim, name, reportStage);
    let bot: TelegramBot;
    let named = false;
    let notice: string | null = null;
    if (found.kind === 'found') {
      bot = found.bot;
      named = found.named;
      if (found.createdHere) reportStage('bot-chat');
    } else {
      const reclaimed = found.reclaimable ? await reclaimFor(requesterSessionId, claim) : null;
      if (reclaimed === null) return failedBecause(found.reason);
      bot = reclaimed.bot;
      notice = `Took @${bot.username} from «${reclaimed.holderName}» (card done)`;
    }
    let chatOpened: Promise<void>;
    let stateDir: string;
    if (chatOpening === 'after-giving') {
      stateDir = writeBotFolder(home, bot, account.userId);
      chatOpened = openChat(bot);
      runAfterGiving(chatOpened.then(() => finishGiving(bot, name, named)));
    } else {
      if (!telegramBotChatOpened(db, bot.id)) reportStage('bot-chat');
      await openChat(bot);
      chatOpened = Promise.resolve();
      stateDir = writeBotFolder(home, bot, account.userId);
      await finishGiving(bot, name, named);
    }
    return notice === null
      ? { kind: 'given', bot, stateDir, chatOpened }
      : { kind: 'given', bot, stateDir, chatOpened, notice };
  };

  return {
    reserveForLaunch: (launchName, displayName, reportStage = ignoreStage) =>
      give(
        (bot) => {
          reserveTelegramBot(db, bot.id, launchName);
        },
        displayName,
        reportStage,
        null,
        'before-giving',
      ),
    giveToSession: (sessionId, displayName) =>
      give(
        (bot) => {
          bindTelegramBot(db, bot.telegramBotId, sessionId);
        },
        displayName,
        ignoreStage,
        sessionId,
        'after-giving',
      ),
    cancelReservation: (bot) => {
      cancelTelegramBotReservation(db, bot.id);
    },
    createSpare,
    openChatOf: openChat,
    isReady: () => options.account() !== null,
    runBotFather,
    busyUntil,
    stateDirOfSession: (sessionId) => {
      const bot = telegramBotOfSession(db, sessionId);
      if (bot === null) return null;
      const userId = options.storedUserId();
      if (userId !== null) return writeBotFolder(home, bot, userId);
      const folder = telegramBotFolder(home, bot.telegramBotId);
      return existsSync(folder) ? folder : null;
    },
    keepSpare,
    settled: async () => {
      await allAfterGiving();
      await spareCheck;
      while (markDrained !== null) await drained;
    },
    close: async () => {
      closed = true;
      await waitWithin(
        allAfterGiving()
          .then(() => spareCheck)
          .then(() => drained),
        closeWaitMs,
      );
    },
  };
}

const ignoreStage: BotStageReport = () => undefined;

function reportingEachStageOnce(report: BotStageReport): BotStageReport {
  let last: BotLaunchStage | null = null;
  return (stage) => {
    if (stage === last) return;
    last = stage;
    report(stage);
  };
}

function isUsernameTaken(error: unknown): boolean {
  return error instanceof BotFatherRefused && /taken|occupied/i.test(error.reply);
}

function failedBecause(reason: string): BotGiving {
  return { kind: 'failed', notice: `Started without a Telegram bot: ${reason}` };
}

function secondsOf(waitMs: number): string {
  const seconds = Math.round(waitMs / 1000);
  return `${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`;
}

function reasonOf(error: unknown): string {
  if (error instanceof BotLimitReached) {
    return `the account already has ${String(botFatherBotLimit)} bots`;
  }
  if (error instanceof BotFatherBusy) {
    return `BotFather asks to wait ${secondsOf(error.retryAfterSeconds * 1000)}`;
  }
  if (error instanceof BotFatherSilent) return 'BotFather did not answer';
  if (error instanceof BotFatherRefused) return 'BotFather refused to create one';
  if (error instanceof TelegramSignedOut) return 'the Telegram account is signed out';
  if (error instanceof TelegramUnreachable) return error.message;
  return 'Telegram could not be reached';
}

async function waitWithin<T>(work: Promise<T>, waitMs: number): Promise<Waited<T>> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<Waited<T>>((resolve) => {
    timer = setTimeout(
      () => {
        resolve({ kind: 'timeout' });
      },
      Math.max(waitMs, 0),
    );
  });
  try {
    return await Promise.race([
      work.then(
        (value): Waited<T> => ({ kind: 'done', value }),
        (error: unknown): Waited<T> => ({ kind: 'failed', error }),
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
