import { HttpError } from './http-json.ts';
import { onlyOnBoardMachine } from './remote-api.ts';
import { created, type Route, type RouteContext, type RouteResult } from './routes.ts';

export const signInLinksPath = '/api/sign-in-links';

export const signInRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: /^\/api\/sign-in-links$/,
    automatic: true,
    changesData: false,
    access: 'board-machine',
    handle: ({ signInLinks }) => created({ path: `${signInLinksPath}/${signInLinks.issue()}` }),
  },
  {
    method: 'GET',
    pattern: /^\/api\/sign-in-links\/([\w-]+)$/,
    changesData: false,
    access: 'anyone',
    handle: openSignedIn,
  },
];

function openSignedIn({ params, viewer, signInLinks, boardToken }: RouteContext): RouteResult {
  if (viewer === 'remote') throw new HttpError(403, onlyOnBoardMachine);
  const location = signInLinks.redeem(params[0] ?? '') ? `/#token=${boardToken}` : '/';
  return { status: 302, body: null, redirect: { location } };
}
