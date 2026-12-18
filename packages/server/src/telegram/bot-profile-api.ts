import { saveTelegramBotProfile, telegramBotProfile } from '@tracker/core';
import { HttpError } from '../http-json.ts';
import { ok, type Route, type RouteContext, type RouteResult } from '../routes.ts';
import {
  avatarSizeLimit,
  avatarTypeOf,
  profileProblemsOf,
  readAvatar,
  removeAvatar,
  writeAvatar,
} from './bot-profile.ts';

const avatarContentTypes = { png: 'image/png', jpeg: 'image/jpeg' } as const;

function profileAndQueue(context: RouteContext): RouteResult {
  return ok({
    profile: telegramBotProfile(context.db),
    queue: context.profileUpdater.status(),
  });
}

export const botProfileRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/telegram\/profile$/,
    changesData: false,
    access: 'full-access',
    handle: profileAndQueue,
  },
  {
    method: 'PUT',
    pattern: /^\/api\/telegram\/profile$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      const { problems, fields } = profileProblemsOf(context.body);
      if (Object.keys(problems).length > 0) {
        return { status: 400, body: { error: 'Fix the marked fields', problems } };
      }
      saveTelegramBotProfile(context.db, { ...telegramBotProfile(context.db), ...fields });
      context.profileUpdater.recheckAll();
      void context.botMenus.check();
      return profileAndQueue(context);
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/telegram\/profile\/avatar$/,
    changesData: false,
    access: 'full-access',
    handle: ({ db, home }) => {
      const { avatar } = telegramBotProfile(db);
      const data = avatar === null ? null : readAvatar(home, avatar);
      if (avatar === null || data === null) throw new HttpError(404, 'No avatar is set');
      return { status: 200, body: null, file: { contentType: avatarContentTypes[avatar], data } };
    },
  },
  {
    method: 'PUT',
    pattern: /^\/api\/telegram\/profile\/avatar$/,
    changesData: false,
    access: 'full-access',
    rawBodyLimit: avatarSizeLimit,
    handle: (context) => {
      const image = context.rawBody ?? Buffer.alloc(0);
      const type = avatarTypeOf(image);
      if (type === null) throw new HttpError(400, 'Choose a PNG or JPEG image.');
      writeAvatar(context.home, image, type);
      saveTelegramBotProfile(context.db, { ...telegramBotProfile(context.db), avatar: type });
      context.profileUpdater.recheckAll();
      return profileAndQueue(context);
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/telegram\/profile\/avatar$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      removeAvatar(context.home);
      saveTelegramBotProfile(context.db, { ...telegramBotProfile(context.db), avatar: null });
      return profileAndQueue(context);
    },
  },
];
