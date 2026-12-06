import { listSessionTelegramBots, type TelegramStatus } from '@tracker/core';
import { requiredPositiveInteger, requiredSecret, requiredText } from '../fields.ts';
import { ok, type Route, type RouteContext, type RouteResult } from '../routes.ts';
import { telegramPrerequisites } from './prerequisites.ts';

async function telegramStatus(context: RouteContext): Promise<RouteResult> {
  const { state, account } = await context.telegram.status();
  const status: TelegramStatus = {
    state,
    account: account === null || context.viewer === 'local' ? account : { ...account, phone: null },
    prerequisites: telegramPrerequisites(context.env, context.userHome),
    viewer: context.viewer,
    sessionBots: listSessionTelegramBots(context.db),
  };
  return ok(status);
}

export const telegramRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/telegram$/,
    changesData: false,
    access: 'full-access',
    handle: telegramStatus,
  },
  {
    method: 'POST',
    pattern: /^\/api\/telegram\/sign-in$/,
    changesData: false,
    access: 'board-machine',
    handle: async (context) => {
      const { body } = context;
      await context.telegram.startSignIn({
        apiId: requiredPositiveInteger(body, 'apiId'),
        apiHash: requiredText(body, 'apiHash'),
        phone: requiredText(body, 'phone'),
      });
      return telegramStatus(context);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/telegram\/code$/,
    changesData: false,
    access: 'board-machine',
    handle: async (context) => {
      await context.telegram.submitCode(requiredText(context.body, 'code'));
      context.bots.keepSpare();
      context.profileUpdater.recheckAll();
      return telegramStatus(context);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/telegram\/password$/,
    changesData: false,
    access: 'board-machine',
    handle: async (context) => {
      await context.telegram.submitPassword(requiredSecret(context.body, 'password'));
      context.bots.keepSpare();
      context.profileUpdater.recheckAll();
      return telegramStatus(context);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/telegram\/cancel$/,
    changesData: false,
    access: 'board-machine',
    handle: async (context) => {
      await context.telegram.cancelSignIn();
      return telegramStatus(context);
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/telegram$/,
    changesData: false,
    access: 'board-machine',
    handle: async (context) => {
      await context.telegram.disconnect();
      return telegramStatus(context);
    },
  },
];
