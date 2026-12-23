import type { DatabaseSync } from 'node:sqlite';
import {
  addNote,
  addPlanItem,
  attachToStep,
  type CardChanges,
  type CardEventAction,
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
  getSession,
  type ItemPlacement,
  inTransaction,
  isTourSession,
  latestUsage,
  listCardSummaries,
  listLiveSessions,
  listProjects,
  markDoneStepsSeen,
  markReplySeen,
  movePlanItem,
  moveStepToList,
  noteOfRequest,
  placeOfItem,
  planItemOfRequest,
  positionBeside,
  recordCardEvent,
  restoreNote,
  restorePlanItem,
  SessionAlreadyHasCard,
  SessionNotOnCard,
  sessionsOfCard,
  setPlanItemDone,
  setSessionIcon,
  setStepStatus,
  tourDemoOf,
  updateCard,
} from '@tracker/core';
import { accountRoutes } from './account-api.ts';
import { attachmentIdsOf, attachmentRoutes, noteBodyOf, stepTextOf } from './attachment-api.ts';
import { cardHistoryRoutes } from './card-history-api.ts';
import { clientErrorRoutes } from './client-error-log.ts';
import {
  absolutePath,
  itemPlacementOf,
  numberParam,
  optionalBoolean,
  optionalClaudeArgs,
  optionalIdList,
  optionalNonEmptyText,
  optionalPauseThreshold,
  optionalPositiveInteger,
  optionalRequestId,
  optionalSessionId,
  optionalStatus,
  optionalStepStatus,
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
import { launchProfileIdFrom, launchProfileRoutes } from './launch-profile-api.ts';
import { listMachineSessions, resumeMachineSession } from './machine-session-api.ts';
import { planListRoutes } from './plan-list-api.ts';
import { proxyRoutes } from './proxy-api.ts';
import { questionRoutes } from './question-api.ts';
import {
  authorOfReach,
  cardSummaryWithinReach,
  cardViewWithinReach,
  notForThisDevice,
  projectsWithinReach,
  type Reach,
  requireAllowedFolder,
  requireAttachmentsWithinReach,
  seesCard,
  seesSession,
} from './reach.ts';
import { relayServerRoutes } from './relay-deploy/relay-server-api.ts';
import { releaseRoutes } from './release-api.ts';
import { remoteRoutes } from './remote-api.ts';
import { created, ok, type Route, type RouteContext, type RouteResult } from './routes.ts';
import { askSessionToRefreshPlan, sendStepsToSession } from './send-steps.ts';
import { resumeWithinAllowance, startWithinAllowance } from './session-allowance.ts';
import { endSessionFromBoard } from './session-end.ts';
import { sessionFileRoutes } from './session-file-api.ts';
import { sessionIconRoutes } from './session-icon-api.ts';
import {
  keepShownCopy,
  listSessionCopies,
  moveSession,
  resumeSession,
  saveSessionClaudeArgs,
  startCardSession,
} from './session-launch.ts';
import { pauseSessionByHand, resumePausedSession } from './session-pause.ts';
import { continueSessionProcess, reportSessionProcess } from './session-process.ts';
import { signInRoutes } from './sign-in-api.ts';
import { requireKnownSpace, spaceRoutes } from './space-api.ts';
import { statisticsRoutes } from './statistics.ts';
import { deleteStepTellingSession } from './step-cancel.ts';
import { askAboutSteps, askAboutSubstep, replyInThread } from './step-question.ts';
import { substepRoutes } from './substep-api.ts';
import { botProfileRoutes } from './telegram/bot-profile-api.ts';
import { sessionTelegramRoutes } from './telegram/session-telegram-api.ts';
import { telegramRoutes } from './telegram/telegram-api.ts';
import { startTourSession, tourRoutes } from './tour.ts';

const id = '([1-9][0-9]{0,14})';
const ofCard = { card: 0 } as const;
const ofCardWrite = { cardWrite: 0 } as const;
const ofOwnSession = { ownSession: 0 } as const;
const ofSession = { session: 0 } as const;

function cardRoute(suffix: string): RegExp {
  return new RegExp(`^/api/cards/${id}${suffix}$`);
}

export const apiRoutes: readonly Route[] = [
  ...spaceRoutes,
  ...folderRoutes,
  ...questionRoutes,
  ...telegramRoutes,
  ...sessionTelegramRoutes,
  ...proxyRoutes,
  ...launchProfileRoutes,
  ...botProfileRoutes,
  ...remoteRoutes,
  ...accountRoutes,
  ...releaseRoutes,
  ...statisticsRoutes,
  ...signInRoutes,
  ...relayServerRoutes,
  ...attachmentRoutes,
  ...sessionIconRoutes,
  ...sessionFileRoutes,
  ...tourRoutes,
  ...planListRoutes,
  ...substepRoutes,
  ...cardHistoryRoutes,
  ...clientErrorRoutes,
  {
    method: 'GET',
    pattern: /^\/api\/projects$/,
    changesData: false,
    access: 'filtered-by-reach',
    handle: ({ db, reach }) => ok(projectsWithinReach(db, reach, listProjects(db))),
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects$/,
    changesData: true,
    access: 'starts-sessions',
    handle: ({ db, body, reach }) => {
      const path = absolutePath(body, 'path');
      requireAllowedFolder(reach, path);
      return created(ensureProject(db, path));
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/cards$/,
    changesData: false,
    access: 'filtered-by-reach',
    handle: (context) =>
      ok(
        listCardSummaries(
          context.db,
          { ...projectFilterOf(context.query), ...requireKnownSpace(context) },
          (sessionId) => seesSession(context.reach, sessionId),
        )
          .filter((summary) => seesCard(context.reach, summary.card.id))
          .map((summary) => cardSummaryWithinReach(context.reach, summary)),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/api\/cards$/,
    changesData: true,
    access: 'starts-sessions',
    handle: ({ db, body, reach }) => created(createUserCard(db, body, reach)),
  },
  {
    method: 'GET',
    pattern: cardRoute(''),
    changesData: false,
    access: ofCard,
    handle: ({ db, reach, params }) => ok(viewOf(db, reach, numberParam(params, 0))),
  },
  {
    method: 'PATCH',
    pattern: cardRoute(''),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const changes = {
        title: optionalNonEmptyText(body, 'title'),
        description: optionalText(body, 'description'),
        status: optionalStatus(body, 'status'),
        autoSend: optionalBoolean(body, 'autoSend'),
        pauseAtPercent: optionalPauseThreshold(body, 'pauseAtPercent'),
      };
      requireSomeChange(changes);
      updateCardRecorded(db, cardId, withoutUndefined(changes), authorOfReach(reach));
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: cardRoute(''),
    changesData: true,
    access: ofCardWrite,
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
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const attachmentIds = attachmentIdsOf(body);
      requireAttachmentsWithinReach(db, reach, cardId, attachmentIds);
      const requestId = optionalRequestId(body, 'requestId') ?? null;
      const listId =
        body['listId'] === undefined ? undefined : requiredPositiveInteger(body, 'listId');
      inTransaction(db, () => {
        if (requestId !== null && planItemOfRequest(db, cardId, requestId) !== null) return;
        const text = stepTextOf(db, cardId, body, attachmentIds);
        addPlanItem(db, cardId, text, authorOfReach(reach), {
          attachmentIds,
          requestId,
          ...(listId === undefined ? {} : { listId }),
        });
      });
      return created(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute('/items/seen'),
    automatic: true,
    changesData: true,
    access: ofCard,
    handle: ({ db, params, body }) => {
      const itemIds = optionalIdList(body, 'itemIds') ?? [];
      markDoneStepsSeen(db, numberParam(params, 0), itemIds);
      return ok({ seen: itemIds.length });
    },
  },
  {
    method: 'PATCH',
    pattern: cardRoute(`/items/${id}`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const itemId = numberParam(params, 1);
      const text = optionalNonEmptyText(body, 'text');
      const done = optionalBoolean(body, 'done');
      const status = optionalStepStatus(body, 'status');
      const attachmentIds = optionalIdList(body, 'attachmentIds');
      requireSomeChange({ text, done, status, attachmentIds });
      requireAttachmentsWithinReach(db, reach, cardId, attachmentIds ?? []);
      if (done !== undefined && status !== undefined) {
        throw new HttpError(400, 'Give done or status, not both');
      }
      inTransaction(db, () => {
        const { listId, position } = placeOfItem(db, cardId, itemId);
        if (text !== undefined)
          editPlanItem(db, cardId, position, text, authorOfReach(reach), listId);
        if (attachmentIds !== undefined) attachToStep(db, cardId, itemId, attachmentIds);
        if (done !== undefined)
          setPlanItemDone(db, cardId, position, done, authorOfReach(reach), listId);
        if (status !== undefined) setStepStatus(db, cardId, itemId, status, authorOfReach(reach));
      });
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/move`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const itemId = numberParam(params, 1);
      const placement = itemPlacementOf(body);
      inTransaction(db, () => {
        const to = positionOfPlacement(db, cardId, itemId, placement);
        const { listId, position } = placeOfItem(db, cardId, itemId);
        movePlanItem(db, cardId, position, to, listId, authorOfReach(reach));
      });
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/list`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      moveStepToList(
        db,
        cardId,
        numberParam(params, 1),
        requiredPositiveInteger(body, 'listId'),
        authorOfReach(reach),
      );
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: cardRoute(`/items/${id}`),
    changesData: true,
    access: ofCardWrite,
    handle: async ({ db, reach, env, processes, sends, params }) => {
      const cardId = numberParam(params, 0);
      const sessionNotice = await deleteStepTellingSession(
        { db, env, processes, sends },
        cardId,
        numberParam(params, 1),
        authorOfReach(reach),
      );
      return ok({ ...viewOf(db, reach, cardId), sessionNotice });
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/restore`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params }) => {
      const cardId = numberParam(params, 0);
      restorePlanItem(db, cardId, numberParam(params, 1), authorOfReach(reach));
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/items/${id}/question`),
    changesData: true,
    access: ofCardWrite,
    handle: async ({ db, reach, env, processes, sends, params, body }) => {
      const sender = { db, env, processes, sends };
      const cardId = numberParam(params, 0);
      const itemId = numberParam(params, 1);
      const question = requiredText(body, 'question');
      const by = authorOfReach(reach);
      const threadId = optionalPositiveInteger(body, 'threadId');
      if (threadId === undefined) {
        const substepId = optionalPositiveInteger(body, 'substepId');
        return ok(
          substepId === undefined
            ? await askAboutSteps(sender, cardId, [itemId], question, by)
            : await askAboutSubstep(sender, cardId, itemId, substepId, question, by),
        );
      }
      const thread = {
        id: threadId,
        sees: (sessionId: string) => seesSession(reach, sessionId),
      };
      return ok(await replyInThread(sender, cardId, itemId, thread, question, by));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute('/question'),
    changesData: true,
    access: ofCardWrite,
    handle: async ({ db, reach, env, processes, sends, params, body }) =>
      ok(
        await askAboutSteps(
          { db, env, processes, sends },
          numberParam(params, 0),
          optionalIdList(body, 'itemIds') ?? [],
          requiredText(body, 'question'),
          authorOfReach(reach),
        ),
      ),
  },
  {
    method: 'POST',
    pattern: cardRoute('/send'),
    changesData: true,
    access: ofCardWrite,
    handle: async ({ db, reach, env, processes, sends, params, body }) =>
      ok(
        await sendStepsToSession(
          { db, env, processes, sends },
          numberParam(params, 0),
          optionalIdList(body, 'itemIds') ?? [],
          optionalPositiveInteger(body, 'listId'),
          authorOfReach(reach),
        ),
      ),
  },
  {
    method: 'POST',
    pattern: cardRoute('/refresh-plan'),
    changesData: false,
    access: ofCardWrite,
    handle: async ({ db, env, processes, sends, params }) =>
      ok(await askSessionToRefreshPlan({ db, env, processes, sends }, numberParam(params, 0))),
  },
  {
    method: 'POST',
    pattern: cardRoute('/notes'),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const attachmentIds = attachmentIdsOf(body);
      requireAttachmentsWithinReach(db, reach, cardId, attachmentIds);
      const requestId = optionalRequestId(body, 'requestId') ?? null;
      inTransaction(db, () => {
        if (requestId !== null && noteOfRequest(db, cardId, requestId) !== null) return;
        addNote(
          db,
          cardId,
          authorOfReach(reach),
          noteBodyOf(body, attachmentIds),
          attachmentIds,
          requestId,
        );
      });
      return created(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: cardRoute(`/notes/${id}`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params }) => {
      const cardId = numberParam(params, 0);
      deleteNote(db, cardId, numberParam(params, 1), authorOfReach(reach));
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: cardRoute(`/notes/${id}/restore`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params }) => {
      const cardId = numberParam(params, 0);
      restoreNote(db, cardId, numberParam(params, 1), authorOfReach(reach));
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'GET',
    pattern: cardRoute('/launch'),
    changesData: false,
    access: ofCard,
    handle: ({ launchStages, params }) =>
      ok({ stages: [...(launchStages.get(numberParam(params, 0)) ?? [])] }),
  },
  {
    method: 'POST',
    pattern: cardRoute('/sessions'),
    changesData: true,
    access: ofCardWrite,
    handle: async (context) => {
      const { db, params, body, reach } = context;
      const resume = optionalSessionId(body, 'resume') ?? null;
      const claudeArgs = optionalClaudeArgs(body, 'claudeArgs');
      if (resume !== null && claudeArgs !== undefined) {
        throw new HttpError(
          400,
          'claudeArgs apply only to a new session; change them in the session settings',
        );
      }
      const profileId =
        body['profileId'] === undefined ? null : launchProfileIdFrom(body, 'profileId');
      if (resume !== null && profileId !== null) {
        throw new HttpError(
          400,
          'profileId applies only to a new session; change it in the session settings',
        );
      }
      if (profileId !== null && context.reach.kind === 'limited') {
        throw new HttpError(403, 'Only a device with full access chooses a launch profile');
      }
      const telegramBot = optionalBoolean(body, 'telegramBot');
      if (resume !== null && telegramBot !== undefined && context.reach.kind === 'limited') {
        throw new HttpError(403, 'Only a device with full access changes the bot of a session');
      }
      const cardId = numberParam(params, 0);
      const project = getProject(db, getCard(db, cardId).projectId);
      const tourDemo = tourDemoOf(db);
      if (tourDemo?.cardId === cardId && (resume === null || isTourSession(db, resume))) {
        return startTourSession(context, tourDemo);
      }
      const started = (result: RouteResult) => {
        recordCardEvent(db, cardId, {
          by: authorOfReach(reach),
          action: resume === null ? 'started' : 'resumed',
          subject: 'session',
          text: resume ?? '',
        });
        return result;
      };
      if (resume === null) {
        return started(
          await startWithinAllowance(context, cardId, project.path, () =>
            startCardSession(
              context,
              cardId,
              project.path,
              claudeArgs ?? [],
              profileId,
              telegramBot ?? true,
            ),
          ),
        );
      }
      if (!sessionsOfCard(db, cardId).some((session) => session.id === resume)) {
        throw new SessionNotOnCard(resume, cardId);
      }
      return started(
        await resumeWithinAllowance(context, resume, () =>
          resumeSession(context, resume, cardId, telegramBot),
        ),
      );
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions$/,
    changesData: false,
    access: 'filtered-by-reach',
    handle: (context) => {
      if (context.query.get('scope') !== 'machine') {
        return ok(
          listLiveSessions(context.db, {
            ...requireKnownSpace(context),
            ...(context.reach.kind === 'limited'
              ? { onlySessionIds: [...context.reach.sessionIds] }
              : {}),
          }),
        );
      }
      if (context.reach.kind === 'limited') {
        throw new HttpError(403, notForThisDevice, 'limited-device');
      }
      return listMachineSessions(context);
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/machine$/,
    changesData: false,
    access: 'signed-in',
    handle: ({ userHome }) => ok({ userHome }),
  },
  {
    method: 'GET',
    pattern: /^\/api\/usage$/,
    changesData: false,
    access: 'filtered-by-reach',
    handle: ({ db, reach }) => ok(reach.kind === 'limited' ? null : latestUsage(db)),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/pause$/,
    changesData: true,
    access: ofSession,
    handle: async (context) =>
      recordedOnCard(
        context,
        'paused',
        await pauseSessionByHand(context, sessionIdParam(context.params, 0, 'session')),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/unpause$/,
    changesData: true,
    access: ofSession,
    handle: async (context) =>
      recordedOnCard(
        context,
        'resumed',
        await resumePausedSession(context, sessionIdParam(context.params, 0, 'session')),
      ),
  },
  {
    method: 'GET',
    pattern: /^\/api\/terminal-theme$/,
    changesData: false,
    access: 'signed-in',
    handle: async ({ query, terminalTheme }) =>
      ok(await terminalTheme(query.get('refresh') === '1')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/card$/,
    changesData: true,
    access: ofSession,
    handle: ({ db, reach, params }) =>
      createSessionCard(db, reach, sessionIdParam(params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/resume$/,
    changesData: true,
    access: 'full-access',
    handle: (context) =>
      resumeMachineSession(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/move$/,
    changesData: true,
    access: ofSession,
    handle: (context) => moveSession(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions\/([^/]+)\/copies$/,
    changesData: false,
    access: ofSession,
    handle: (context) => listSessionCopies(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/keep$/,
    changesData: true,
    access: ofSession,
    handle: (context) => keepShownCopy(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'GET',
    pattern: /^\/api\/sessions\/([^/]+)\/process$/,
    changesData: false,
    access: ofSession,
    handle: (context) =>
      reportSessionProcess(context, sessionIdParam(context.params, 0, 'session')),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/sessions\/([^/]+)\/icon$/,
    changesData: true,
    access: ofSession,
    handle: ({ db, params, body }) =>
      ok(setSessionIcon(db, sessionIdParam(params, 0, 'session'), iconOf(body))),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/seen$/,
    changesData: true,
    automatic: true,
    access: ofSession,
    handle: ({ db, params }) => ok(markReplySeen(db, sessionIdParam(params, 0, 'session'))),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/sessions\/([^/]+)\/claude-args$/,
    changesData: true,
    access: ofOwnSession,
    handle: (context) =>
      saveSessionClaudeArgs(
        context,
        sessionIdParam(context.params, 0, 'session'),
        requiredClaudeArgs(context.body, 'claudeArgs'),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/end$/,
    changesData: true,
    access: ofSession,
    handle: async (context) =>
      recordedOnCard(
        context,
        'ended',
        await endSessionFromBoard(context, sessionIdParam(context.params, 0, 'session')),
      ),
  },
  {
    method: 'POST',
    pattern: /^\/api\/sessions\/([^/]+)\/continue$/,
    changesData: true,
    access: ofSession,
    handle: (context) =>
      continueSessionProcess(context, sessionIdParam(context.params, 0, 'session')),
  },
];

function recordedOnCard(
  { db, params, reach }: RouteContext,
  action: CardEventAction,
  result: RouteResult,
): RouteResult {
  const { id: sessionId, cardId } = getSession(db, sessionIdParam(params, 0, 'session'));
  if (cardId !== null) {
    const by = authorOfReach(reach);
    recordCardEvent(db, cardId, { by, action, subject: 'session', text: sessionId });
  }
  return result;
}

function updateCardRecorded(
  db: DatabaseSync,
  cardId: number,
  changes: CardChanges,
  by: string,
): void {
  inTransaction(db, () => {
    const before = getCard(db, cardId);
    const after = updateCard(db, cardId, changes);
    if (after.title !== before.title) {
      recordCardEvent(db, cardId, {
        by,
        action: 'edited',
        subject: 'card',
        text: after.title,
        before: before.title,
      });
    }
    if (after.status !== before.status) {
      recordCardEvent(db, cardId, {
        by,
        action: 'moved',
        subject: 'card',
        text: after.status,
        before: before.status,
      });
    }
  });
}

function viewOf(db: DatabaseSync, reach: Reach, cardId: number): CardView {
  return cardViewWithinReach(reach, getCardView(db, cardId));
}

function createSessionCard(db: DatabaseSync, reach: Reach, sessionId: string): RouteResult {
  try {
    return created(cardViewWithinReach(reach, createCardForSession(db, sessionId)));
  } catch (error) {
    if (error instanceof SessionAlreadyHasCard) {
      return { status: 409, body: viewOf(db, reach, error.cardId) };
    }
    throw error;
  }
}

function iconOf(body: JsonObject): string | null {
  const icon = body['icon'];
  if (icon === null || typeof icon === 'string') return icon;
  throw new HttpError(400, 'icon must be a string or null');
}

function createUserCard(db: DatabaseSync, body: JsonObject, reach: Reach): CardView {
  const projectId = requiredPositiveInteger(body, 'projectId');
  const title = requiredText(body, 'title');
  const description = optionalText(body, 'description') ?? '';
  const items = optionalTextList(body, 'items') ?? [];
  return inTransaction(db, () => {
    requireAllowedFolder(reach, getProject(db, projectId).path);
    const card = createCard(db, {
      projectId,
      title,
      description,
      createdBy: 'user',
      items,
      ...(reach.deviceId === null ? {} : { createdByDevice: reach.deviceId }),
    });
    return viewOf(db, reach, card.id);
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
