import { HttpError } from './http-json.ts';
import { ok, type Route } from './routes.ts';

const remoteRoute = /^\/api\/remote$/;

export const remoteRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: remoteRoute,
    changesData: false,
    handle: ({ remote }) => ok(remote.status()),
  },
  {
    method: 'POST',
    pattern: remoteRoute,
    changesData: false,
    handle: ({ remote, body }) => {
      const enabled = body['enabled'];
      if (typeof enabled !== 'boolean') throw new HttpError(400, 'enabled must be true or false');
      return ok(remote.setEnabled(enabled));
    },
  },
];
