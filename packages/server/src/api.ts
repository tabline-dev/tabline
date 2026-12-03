import type { DatabaseSync } from 'node:sqlite';
import {
  addNote,
  addPlanItem,
  type CardView,
  createCard,
  createCardForSession,
  editPlanItem,
  ensureProject,
  getCard,
  getCardView,
  getProject,
  getSession,
  type ItemPlacement,
  inTransaction,
  listCardSummaries,
  listLiveSessions,
  listProjects,
  movePlanItem,
  positionBeside,
  positionOfItem,
  SessionAlreadyHasCard,
  SessionNotOnCard,
  sessionsOfCard,
  setPlanItemDone,
  updateCard,
  userAuthor,
} from '@tracker/core';
import {
  absolutePath,
  itemPlacementOf,
  numberParam,
  optionalBoolean,
  optionalNonEmptyText,
  optionalSessionId,
  optionalStatus,
  optionalText,
  optionalTextList,
  projectFilterOf,
  requiredPositiveInteger,
  requiredText,
  requireSomeChange,
  sessionIdParam,
} from './fields.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { created, ok, type Route, type RouteContext, type RouteResult } from './routes.ts';
import {
  type Launch,
  LaunchFailure,
  launchSessionAsync,
  type Tmux,
  tmuxAvailableCached,
} from './tmux.ts';

const id = '([1-9][0-9]{0,14})';

function cardRoute(suffix: string): RegExp {
  return new RegExp(`^/api/cards/${id}${suffix}$`);
}

export const apiRoutes: readonly Route[] = [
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
    handle: ({ db, query }) => ok(listCardSummaries(db, projectFilterOf(query))),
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
      };
      requireSomeChange(changes);
      updateCard(db, cardId, withoutUndefined(changes));
      return ok(getCardView(db, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute('/items'),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      addPlanItem(db, cardId, requiredText(body, 'text'));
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
        if (text !== undefined) editPlanItem(db, cardId, position, text);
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
    method: 'POST',
    pattern: cardRoute('/notes'),
    changesData: true,
    handle: ({ db, params, body }) => {
      const cardId = numberParam(params, 0);
      addNote(db, cardId, userAuthor, requiredText(body, 'body'));
      return created(getCardView(db, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute('/sessions'),
    changesData: true,
    handle: async ({ db, params, body, tmux, env }) => {
      const resume = optionalSessionId(body, 'resume') ?? null;
      const cardId = numberParam(params, 0);
      const project = getProject(db, getCard(db, cardId).projectId);
      if (resume !== null && !sessionsOfCard(db, cardId).some((session) => session.id === resume)) {
        throw new SessionNotOnCard(resume, cardId);
      }
      requireTmux(env);
      return created({
        target: await launchInTmux(tmux, env, {
          cwd: project.path,
          cardId,
          resume,
          claudeArgs: [],
        }),
      });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions$/,
    changesData: false,
    handle: ({ db }) => ok(listLiveSessions(db)),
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
    pattern: /^\/api\/sessions\/([^/]+)\/move$/,
    changesData: true,
    handle: (context) => moveSession(context, sessionIdParam(context.params, 0, 'session')),
  },
];

function requireTmux(env: NodeJS.ProcessEnv): void {
  if (!tmuxAvailableCached(env)) {
    throw new HttpError(
      409,
      'The board needs tmux to start sessions; install it and restart the board',
    );
  }
}

async function launchInTmux(tmux: Tmux, env: NodeJS.ProcessEnv, launch: Launch): Promise<string> {
  try {
    return await launchSessionAsync(tmux, launch, env);
  } catch (error) {
    if (error instanceof LaunchFailure) throw new HttpError(409, error.message);
    throw error;
  }
}

const stopRefusals: Readonly<Record<'not-claude' | 'still-running', (pid: number) => string>> = {
  'not-claude': (pid) =>
    `Process ${String(pid)} is not your Claude Code, so the board left it running`,
  'still-running': (pid) =>
    `Claude Code (process ${String(pid)}) did not exit within 5 seconds; close it in its terminal`,
};

async function moveSession(
  { db, tmux, env, stopClaude }: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const session = getSession(db, sessionId);
  if (session.tmuxTarget !== null) {
    throw new HttpError(409, 'The session already runs in tmux; open its terminal instead');
  }
  requireTmux(env);
  const project = getProject(db, session.projectId);
  if (session.claudePid !== null) {
    const outcome = await stopClaude(session.claudePid);
    if (outcome === 'not-claude' || outcome === 'still-running') {
      throw new HttpError(409, stopRefusals[outcome](session.claudePid));
    }
  }
  const target = await launchInTmux(tmux, env, {
    cwd: project.path,
    cardId: session.cardId,
    resume: session.id,
    claudeArgs: [],
  });
  return created({ target });
}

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
