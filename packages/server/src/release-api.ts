import { ok, type Route } from './routes.ts';

export const releaseRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/release$/,
    changesData: false,
    access: 'full-access',
    handle: ({ release }) => ok(release.view()),
  },
];
