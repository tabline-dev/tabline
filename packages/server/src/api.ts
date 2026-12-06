import type { DatabaseSync } from 'node:sqlite';
import {
  addNote,
  addPlanItem,
  type CardView,
  createCard,
  createCardForSession,
  deleteEmptyCard,
  deleteNote,
  editPlanItem,
  ensureProject,
  getCard,
  getCardView,
  getProject,
  type ItemPlacement,
  inTransaction,
  latestUsage,
  listCardSummaries,
  listLiveSessions,
  listProjects,
  movePlanItem,
  noteOfRequest,
  planItemOfRequest,
  positionBeside,
  positionOfItem,
  replaceClaudeArgs,
  restoreNote,
  restorePlanItem,
  SessionAlreadyHasCard,
  SessionNotOnCard,
  sessionsOfCard,
  setPlanItemDone,
  setSessionIcon,
  updateCard,
  userAuthor,
} from '@tracker/core';
import { accountRoutes } from './account-api.ts';
import { attachmentIdsOf, attachmentRoutes, noteBodyOf, stepTextOf } from './attachment-api.ts';
import {
  absolutePath,
  itemPlacementOf,
  numberParam,
  optionalBoolean,
  optionalClaudeArgs,
  optionalIdList,
  optionalNonEmptyText,
  optionalPauseThreshold,
  optionalRequestId,
  optionalSessionId,
  optionalStatus,
  optionalText,
  optionalTextList,
  projectFilterOf,
  requiredClaudeArgs,
  requiredPositiveInteger,
  requiredText,
  requireSomeChange,
  sessionIdParam,
} from './fields.ts';
import { folderRoutes } from './folder-api.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { listMachineSessions, resumeMachineSession } from './machine-session-api.ts';
import { questionRoutes } from './question-api.ts';
import { relayServerRoutes } from './relay-deploy/relay-server-api.ts';
import { remoteRoutes } from './remote-api.ts';
import { created, ok, type Route, type RouteResult } from './routes.ts';
import { askSessionToRefreshPlan, sendStepsToSession } from './send-steps.ts';
import { endSessionFromBoard } from './session-end.ts';
import {
  keepShownCopy,
  listSessionCopies,
  moveSession,
  resumeSession,
  startCardSession,
} from './session-launch.ts';
import { pauseSessionByHand, resumePausedSession } from './session-pause.ts';
import { continueSessionProcess, reportSessionProcess } from './session-process.ts';
import { requireKnownSpace, spaceRoutes } from './space-api.ts';
import { deleteStepTellingSession } from './step-cancel.ts';
import { askAboutStep } from './step-question.ts';
import { botProfileRoutes } from './telegram/bot-profile-api.ts';
import { sessionTelegramRoutes } from './telegram/session-telegram-api.ts';
import { telegramRoutes } from './telegram/telegram-api.ts';

const id = '([1-9][0-9]{0,14})';

function cardRoute(suffix: string): RegExp {
  return new RegExp(`^/api/cards/${id}${suffix}$`);
}

export const apiRoutes: readonly Route[] = [
  ...spaceRoutes,
  ...folderRoutes,
  ...questionRoutes,
  ...telegramRoutes,
  ...sessionTelegramRoutes,
  ...botProfileRoutes,
  ...remoteRoutes,
  ...accountRoutes,
  ...relayServerRoutes,
  ...attachmentRoutes,
  {
    method: 'GET',
    pattern: /^\/api\/projects$/,
    changesData: false,
    handle: ({ db }) => ok(listProjects(db)),
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects$/,
    changesData: true,
    handle: ({ db, body }) => created(ensureProject(db, absolutePath(body, 'path'))),
  },
  {
    method: 'GET',
    pattern: /^\/api\/cards$/,
    changesData: false,
    handle: (context) =>
      ok(
        listCardSummaries(context.db, {
          ...projectFilterOf(context.query),
          ...requireKnownSpace(context),
        }),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/api\/cards$/,
    changesData: true,
    handle: ({ db, body }) => created(createUserCard(db, body)),
  },
  {
    method: 'GET',
    pattern: cardRoute(''),
    changesData: false,
    handle: ({ db, params }) => ok(getCardView(db, numberParam(params, 0))),
  },
  {
    method: 'PATCH',
    pattern: cardRoute(''),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      const changes = {
        title: optionalNonEmptyText(body, 'title'),
        description: optionalText(body, 'description'),
        status: optionalStatus(body, 'status'),
        autoSend: optionalBoolean(body, 'autoSend'),
        pauseAtPercent: optionalPauseThreshold(body, 'pauseAtPercent'),
      };
      requireSomeChange(changes);
      updateCard(db, cardId, withoutUndefined(changes));
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: cardRoute(''),
    changesData: true,
    handle: ({ db, params }) => {
      const cardId = numberParam(params, 0);
      deleteEmptyCard(db, cardId);
      return ok({ deleted: cardId });
    },
  },
  {
    method: 'POST',
    pattern: cardRoute('/items'),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      const attachmentIds = attachmentIdsOf(body);
      const requestId = optionalRequestId(body, 'requestId') ?? null;
      inTransaction(db, () => {
        if (requestId !== null && planItemOfRequest(db, cardId, requestId) !== null) return;
        const text = stepTextOf(db, cardId, body, attachmentIds);
        addPlanItem(db, cardId, text, userAuthor, attachmentIds, requestId);
      });
      return created(getCardView(db, cardId));
    },
  },
  {
    method: 'PATCH',
    pattern: cardRoute(`/items/${id}`),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      const itemId = numberParam(params, 1);
      const text = optionalNonEmptyText(body, 'text');
      const done = optionalBoolean(body, 'done');
      requireSomeChange({ text, done });
      inTransaction(db, () => {
        const position = positionOfItem(db, cardId, itemId);
        if (text !== undefined) editPlanItem(db, cardId, position, text, userAuthor);
        if (done !== undefined) setPlanItemDone(db, cardId, position, done, userAuthor);
      });
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/move`),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      const itemId = numberParam(params, 1);
      const placement = itemPlacementOf(body);
      inTransaction(db, () => {
        const to = positionOfPlacement(db, cardId, itemId, placement);
        movePlanItem(db, cardId, positionOfItem(db, cardId, itemId), to);
      });
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: cardRoute(`/items/${id}`),
    changesData: true,
    handle: async ({ db, env, processes, sends, params }) => {
      const cardId = numberParam(params, 0);
      const sessionNotice = await deleteStepTellingSession(
        { db, env, processes, sends },
        cardId,
        numberParam(params, 1),
      );
      return ok({ ...getCardView(db, cardId), sessionNotice });
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/restore`),
    changesData: true,
    handle: ({ db, params }) => {
      const cardId = numberParam(params, 0);
      restorePlanItem(db, cardId, numberParam(params, 1));
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/question`),
    changesData: false,
    handle: async ({ db, env, processes, sends, params, body }) =>
      ok(
        await askAboutStep(
          { db, env, processes, sends },
          numberParam(params, 0),
          numberParam(params, 1),
          requiredText(body, 'question'),
        ),
      ),
  },
  {
    method: 'POST',
    pattern: cardRoute('/send'),
    changesData: true,
    handle: async ({ db, env, processes, sends, params, body }) =>
      ok(
        await sendStepsToSession(
          { db, env, processes, sends },
          numberParam(params, 0),
          optionalIdList(body, 'itemIds') ?? [],
        ),
      ),
  },
  {
    method: 'POST',
    pattern: cardRoute('/refresh-plan'),
    changesData: false,
    handle: async ({ db, env, processes, sends, params }) =>
      ok(await askSessionToRefreshPlan({ db, env, processes, sends }, numberParam(params, 0))),
  },
  {
    method: 'POST',
    pattern: cardRoute('/notes'),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      const attachmentIds = attachmentIdsOf(body);
      const requestId = optionalRequestId(body, 'requestId') ?? null;
      inTransaction(db, () => {
        if (requestId !== null && noteOfRequest(db, cardId, requestId) !== null) return;
        addNote(db, cardId, userAuthor, noteBodyOf(body, attachmentIds), attachmentIds, requestId);
      });
      return created(getCardView(db, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: cardRoute(`/notes/${id}`),
    changesData: true,
    handle: ({ db, params }) => {
      const cardId = numberParam(params, 0);
      deleteNote(db, cardId, numberParam(params, 1));
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/notes/${id}/restore`),
    changesData: true,
    handle: ({ db, params }) => {
      const cardId = numberParam(params, 0);
      restoreNote(db, cardId, numberParam(params, 1));
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute('/sessions'),
    changesData: true,
    handle: (context) => {
      const { db, params, body } = context;
      const resume = optionalSessionId(body, 'resume') ?? null;
      const claudeArgs = optionalClaudeArgs(body, 'claudeArgs');
      if (resume !== null && claudeArgs !== undefined) {
        throw new HttpError(
          400,
          'claudeArgs apply only to a new session; change them in the session settings',
        );
      }
      const cardId = numberParam(params, 0);
      const project = getProject(db, getCard(db, cardId).projectId);
      if (resume === null) {
        return startCardSession(context, cardId, project.path, claudeArgs ?? []);
      }
      if (!sessionsOfCard(db, cardId).some((session) => session.id === resume)) {
        throw new SessionNotOnCard(resume, cardId);
      }
      return resumeSession(context, resume, cardId);
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions$/,
    changesData: false,
    handle: (context) =>
      context.query.get('scope') === 'machine'
        ? listMachineSessions(context)
        : ok(listLiveSessions(context.db, requireKnownSpace(context))),
  },
  {
    method: 'GET',
    pattern: /^\/api\/machine$/,
    changesData: false,
    handle: ({ userHome }) => ok({ userHome }),
  },
  {
    method: 'GET',
    pattern: /^\/api\/usage$/,
    changesData: false,
    handle: ({ db }) => ok(latestUsage(db)),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/pause$/,
    changesData: true,
    handle: (context) => pauseSessionByHand(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/unpause$/,
    changesData: true,
    handle: (context) => resumePausedSession(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'GET',
    pattern: /^\/api\/terminal-theme$/,
    changesData: false,
    handle: async ({ query, terminalTheme }) =>
      ok(await terminalTheme(query.get('refresh') === '1')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/card$/,
    changesData: true,
    handle: ({ db, params }) => createSessionCard(db, sessionIdParam(params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/resume$/,
    changesData: true,
    handle: (context) =>
      resumeMachineSession(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/move$/,
    changesData: true,
    handle: (context) => moveSession(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions\/([^/]+)\/copies$/,
    changesData: false,
    handle: (context) => listSessionCopies(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/keep$/,
    changesData: true,
    handle: (context) => keepShownCopy(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions\/([^/]+)\/process$/,
    changesData: false,
    handle: (context) =>
      reportSessionProcess(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/sessions\/([^/]+)\/icon$/,
    changesData: true,
    handle: ({ db, params, body }) =>
      ok(setSessionIcon(db, sessionIdParam(params, 0, 'session'), iconOf(body))),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/sessions\/([^/]+)\/claude-args$/,
    changesData: true,
    handle: ({ db, params, body }) =>
      ok(
        replaceClaudeArgs(
          db,
          sessionIdParam(params, 0, 'session'),
          requiredClaudeArgs(body, 'claudeArgs'),
        ),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/end$/,
    changesData: true,
    handle: (context) => endSessionFromBoard(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/continue$/,
    changesData: true,
    handle: (context) =>
      continueSessionProcess(context, sessionIdParam(context.params, 0, 'session')),
  },
];

function createSessionCard(db: DatabaseSync, sessionId: string): RouteResult {
  try {
    return created(createCardForSession(db, sessionId));
  } catch (error) {
    if (error instanceof SessionAlreadyHasCard) {
      return { status: 409, body: getCardView(db, error.cardId) };
    }
    throw error;
  }
}

function iconOf(body: JsonObject): string | null {
  const icon = body['icon'];
  if (icon === null || typeof icon === 'string') return icon;
  throw new HttpError(400, 'icon must be a string or null');
}

function createUserCard(db: DatabaseSync, body: JsonObject): CardView {
  const projectId = requiredPositiveInteger(body, 'projectId');
  const title = requiredText(body, 'title');
  const description = optionalText(body, 'description') ?? '';
  const items = optionalTextList(body, 'items') ?? [];
  return inTransaction(db, () => {
    getProject(db, projectId);
    const card = createCard(db, { projectId, title, description, createdBy: 'user', items });
    return getCardView(db, card.id);
  });
}

function withoutUndefined<T extends object>(
  value: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

function positionOfPlacement(
  db: DatabaseSync,
  cardId: number,
  itemId: number,
  placement: ItemPlacement,
): number {
  if (placement.to !== undefined) return placement.to;
  const side = placement.before === undefined ? 'after' : 'before';
  const anchorId = placement.before ?? placement.after;
  if (anchorId === itemId) throw new HttpError(400, `${side} must name another step`);
  return positionBeside(db, cardId, itemId, anchorId, side);
}
