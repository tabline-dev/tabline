import {
  defaultTelegramInstructions,
  sessionTelegramInstructions,
  setDefaultTelegramInstructions,
  setSessionTelegramInstructions,
  telegramBotOfSession,
} from '@tracker/core';
import { sessionIdParam } from '../fields.ts';
import { HttpError, type JsonObject } from '../http-json.ts';
import { ok, type Route, type RouteContext, type RouteResult } from '../routes.ts';
import {
  connectTelegram,
  disconnectTelegram,
  hasTelegramChannelAtLaunch,
  sessionLaunchFacts,
} from '../session-launch.ts';

const instructionsLengthLimit = 2000;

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

async function sessionTelegram(context: RouteContext, sessionId: string): Promise<RouteResult> {
  const { claudeArgs, outsideBoard } = await sessionLaunchFacts(context, sessionId);
  const bot = telegramBotOfSession(context.db, sessionId);
  const ownBot =
    bot === null &&
    claudeArgs !== null &&
    hasTelegramChannelAtLaunch(context, sessionId, claudeArgs);
  return ok({
    bot: bot === null ? null : { username: bot.username },
    ownBot,
    connectable: bot === null && claudeArgs !== null && !ownBot,
    outsideBoard,
    instructions: sessionTelegramInstructions(context.db, sessionId),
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
    method: 'POST',
    pattern: sessionTelegramRoute('/connect'),
    changesData: true,
    access: 'full-access',
    handle: (context) => connectTelegram(context, sessionOf(context)),
  },
  {
    method: 'POST',
    pattern: sessionTelegramRoute('/disconnect'),
    changesData: true,
    access: 'full-access',
    handle: (context) => disconnectTelegram(context, sessionOf(context)),
  },
];
