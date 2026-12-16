import {
  BotFatherBusy,
  defaultTelegramInstructions,
  getSession,
  listTelegramBotChoices,
  sessionTelegramInstructions,
  setDefaultTelegramInstructions,
  setSessionTelegramInstructions,
  telegramBotOfSession,
  telegramDeclined,
  telegramInstructionsChangedSinceStart,
} from '@tracker/core';
import { optionalSessionId, requiredText, sessionIdParam } from '../fields.ts';
import { HttpError, type JsonObject } from '../http-json.ts';
import { created, ok, type Route, type RouteContext, type RouteResult } from '../routes.ts';
import {
  chooseTelegramBot,
  connectTelegram,
  disconnectTelegram,
  hasTelegramChannelAtLaunch,
  requireBotsSwitchedOn,
  restartWithNewTelegramInstructions,
  sessionLaunchFacts,
  type TelegramBotChoiceRequest,
} from '../session-launch.ts';

const instructionsLengthLimit = 2000;
const botUsernamePattern = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

const sessionTelegramRoute = (suffix: string) =>
  new RegExp(`^/api/sessions/([^/]+)/telegram${suffix}$`);

function sessionOf(context: RouteContext): string {
  return sessionIdParam(context.params, 0, 'session');
}

function instructionsOf(body: JsonObject, nullable: boolean): string | null {
  const value = body['instructions'];
  if (value === null && nullable) return null;
  if (typeof value !== 'string') {
    throw new HttpError(400, `instructions must be ${nullable ? 'a string or null' : 'a string'}`);
  }
  if (value.length > instructionsLengthLimit) {
    throw new HttpError(
      400,
      `instructions must be at most ${String(instructionsLengthLimit)} characters`,
    );
  }
  return value;
}

function botChoiceOf(body: JsonObject): TelegramBotChoiceRequest {
  const username = requiredText(body, 'username').replace(/^@/, '');
  if (!botUsernamePattern.test(username)) {
    throw new HttpError(400, 'username must be the username of a Telegram bot');
  }
  if (body['holderSessionId'] === null) return { username, holderSessionId: null };
  const holderSessionId = optionalSessionId(body, 'holderSessionId');
  if (holderSessionId === undefined) {
    throw new HttpError(400, 'holderSessionId must be a Claude session id or null');
  }
  return { username, holderSessionId };
}

function waitOf(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = `${String(minutes % 60)} min`;
  return hours === 0 ? rest : `${String(hours)} h ${rest}`;
}

function botFatherBusyRefusal(seconds: number): string {
  return `BotFather limits new bots for about ${waitOf(seconds)}; pick a free bot or move one`;
}

function sessionBots(context: RouteContext, sessionId: string): RouteResult {
  getSession(context.db, sessionId);
  return ok({ bots: listTelegramBotChoices(context.db, sessionId) });
}

async function createSessionBot(context: RouteContext, sessionId: string): Promise<RouteResult> {
  getSession(context.db, sessionId);
  requireBotsSwitchedOn(context);
  const bot = await context.bots.createSpare().catch((error: unknown) => {
    if (error instanceof BotFatherBusy) {
      throw new HttpError(409, botFatherBusyRefusal(error.retryAfterSeconds), 'bot-father-busy');
    }
    throw error;
  });
  const choice = listTelegramBotChoices(context.db, sessionId).find(
    (listed) => listed.username === bot.username,
  );
  if (choice === undefined) {
    throw new HttpError(409, `@${bot.username} is no longer on the board; create another`);
  }
  return created({ bot: choice });
}

async function sessionTelegram(context: RouteContext, sessionId: string): Promise<RouteResult> {
  const { claudeArgs, outsideBoard, running } = await sessionLaunchFacts(context, sessionId);
  const bot = telegramBotOfSession(context.db, sessionId);
  const ownBot =
    bot === null &&
    claudeArgs !== null &&
    hasTelegramChannelAtLaunch(context, sessionId, claudeArgs);
  return ok({
    bot: bot === null ? null : { username: bot.username },
    ownBot,
    declined: telegramDeclined(context.db, sessionId),
    connectable: bot === null && claudeArgs !== null && !ownBot,
    outsideBoard,
    instructions: sessionTelegramInstructions(context.db, sessionId),
    instructionsApplyAfterRestart:
      bot !== null && running && telegramInstructionsChangedSinceStart(context.db, sessionId),
  });
}

export const sessionTelegramRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/telegram\/instructions$/,
    changesData: false,
    access: 'full-access',
    handle: ({ db }) => ok({ instructions: defaultTelegramInstructions(db) }),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/telegram\/instructions$/,
    changesData: false,
    access: 'full-access',
    handle: ({ db, body }) => {
      setDefaultTelegramInstructions(db, instructionsOf(body, false) ?? '');
      return ok({ instructions: defaultTelegramInstructions(db) });
    },
  },
  {
    method: 'GET',
    pattern: sessionTelegramRoute(''),
    changesData: false,
    access: 'full-access',
    handle: (context) => sessionTelegram(context, sessionOf(context)),
  },
  {
    method: 'PUT',
    pattern: sessionTelegramRoute('/instructions'),
    changesData: false,
    access: 'full-access',
    handle: async (context) => {
      const sessionId = sessionOf(context);
      setSessionTelegramInstructions(context.db, sessionId, instructionsOf(context.body, true));
      return await sessionTelegram(context, sessionId);
    },
  },
  {
    method: 'GET',
    pattern: sessionTelegramRoute('/bots'),
    changesData: false,
    access: 'full-access',
    handle: (context) => sessionBots(context, sessionOf(context)),
  },
  {
    method: 'POST',
    pattern: sessionTelegramRoute('/bots'),
    changesData: true,
    access: 'full-access',
    handle: (context) => createSessionBot(context, sessionOf(context)),
  },
  {
    method: 'POST',
    pattern: sessionTelegramRoute('/bot'),
    changesData: true,
    access: 'full-access',
    handle: (context) => chooseTelegramBot(context, sessionOf(context), botChoiceOf(context.body)),
  },
  {
    method: 'POST',
    pattern: sessionTelegramRoute('/connect'),
    changesData: true,
    access: 'full-access',
    handle: (context) => connectTelegram(context, sessionOf(context)),
  },
  {
    method: 'POST',
    pattern: sessionTelegramRoute('/restart'),
    changesData: true,
    access: 'full-access',
    handle: (context) => restartWithNewTelegramInstructions(context, sessionOf(context)),
  },
  {
    method: 'POST',
    pattern: sessionTelegramRoute('/disconnect'),
    changesData: true,
    access: 'full-access',
    handle: (context) => disconnectTelegram(context, sessionOf(context)),
  },
];
