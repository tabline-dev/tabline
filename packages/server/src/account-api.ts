import { ok, type Route } from './routes.ts';

export const accountRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/account$/,
    changesData: false,
    access: 'full-access',
    handle: async ({ account, query, viewer }) => {
      if (query.get('refresh') === '1' && viewer === 'local') await account.refresh();
      return ok(account.view(viewer));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/account\/sign-in$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ account, body }) => ok(await account.requestCode(body['email'])),
  },
  {
    method: 'POST',
    pattern: /^\/api\/account\/verify$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ account, body }) => ok(await account.verify(body['code'])),
  },
  {
    method: 'POST',
    pattern: /^\/api\/account\/buy$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ account, body }) => ok(await account.buy(body['planId'])),
  },
  {
    method: 'POST',
    pattern: /^\/api\/account\/waitlist$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ account, body }) =>
      ok(await account.joinWaitlist(body['email'], body['plan'], body['consent'])),
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/account\/sessions\/(\d{1,15})$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ account, params }) => ok(await account.revokeSession(Number(params[0]))),
  },
  {
    method: 'POST',
    pattern: /^\/api\/account\/sign-out$/,
    changesData: false,
    access: 'board-machine',
    handle: async ({ account }) => ok(await account.signOut()),
  },
];
