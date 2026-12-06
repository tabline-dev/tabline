import {
  checkSpaceFolder,
  createSpace,
  deleteSpace,
  getSpace,
  listSpaces,
  resolveSpaceFolders,
  SpaceNotFound,
  updateSpace,
} from '@tracker/core';
import {
  numberParam,
  optionalNonEmptyText,
  optionalTextList,
  requiredFolderList,
  requiredQueryText,
  requiredText,
  requireSomeChange,
  spaceFilterOf,
} from './fields.ts';
import { created, ok, type Route, type RouteContext } from './routes.ts';

const spaceRoute = /^\/api\/spaces\/([1-9][0-9]{0,14})$/;

export function requireKnownSpace(context: RouteContext): { spaceId?: number } {
  const filter = spaceFilterOf(context.query);
  if (filter.spaceId !== undefined && context.reach.kind === 'limited') {
    throw new SpaceNotFound(filter.spaceId);
  }
  if (filter.spaceId !== undefined) getSpace(context.db, filter.spaceId);
  return filter;
}

export const spaceRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/space-folder$/,
    changesData: false,
    access: 'full-access',
    handle: ({ query, userHome }) =>
      ok(checkSpaceFolder(requiredQueryText(query, 'path'), userHome)),
  },
  {
    method: 'GET',
    pattern: /^\/api\/spaces$/,
    changesData: false,
    access: 'filtered-by-reach',
    handle: ({ db, reach }) => ok(reach.kind === 'limited' ? [] : listSpaces(db)),
  },
  {
    method: 'POST',
    pattern: /^\/api\/spaces$/,
    changesData: true,
    access: 'full-access',
    handle: ({ db, body, userHome }) =>
      created(
        createSpace(db, {
          name: requiredText(body, 'name'),
          ...resolveSpaceFolders(requiredFolderList(body, 'folders'), userHome),
        }),
      ),
  },
  {
    method: 'PATCH',
    pattern: spaceRoute,
    changesData: true,
    access: 'full-access',
    handle: ({ db, params, body, userHome }) => {
      const name = optionalNonEmptyText(body, 'name');
      const typedFolders = optionalTextList(body, 'folders');
      requireSomeChange({ name, typedFolders });
      const spaceId = numberParam(params, 0);
      const folders =
        typedFolders === undefined
          ? {}
          : resolveSpaceFolders(typedFolders, userHome, getSpace(db, spaceId).folders);
      return ok(updateSpace(db, spaceId, { ...(name === undefined ? {} : { name }), ...folders }));
    },
  },
  {
    method: 'DELETE',
    pattern: spaceRoute,
    changesData: true,
    access: 'full-access',
    handle: ({ db, params }) => {
      const spaceId = numberParam(params, 0);
      deleteSpace(db, spaceId);
      return ok({ deleted: spaceId });
    },
  },
];
