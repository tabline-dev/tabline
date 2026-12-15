import type { DatabaseSync } from 'node:sqlite';
import {
  addPlanList,
  type CardView,
  deletePlanList,
  getCardView,
  getPlanList,
  inTransaction,
  movePlanList,
  renamePlanList,
  setWorkingList,
  workingListIdOf,
} from '@tracker/core';
import {
  numberParam,
  optionalBoolean,
  optionalNonEmptyText,
  requiredPositiveInteger,
  requiredText,
  requireSomeChange,
} from './fields.ts';
import { HttpError } from './http-json.ts';
import { authorOfReach, cardViewWithinReach, type Reach } from './reach.ts';
import { created, ok, type Route, type RouteContext } from './routes.ts';
import { tellSessionWorkingListChanged } from './working-list-notice.ts';

const id = '([1-9][0-9]{0,14})';
const ofCardWrite = { cardWrite: 0 } as const;

function listRoute(suffix: string): RegExp {
  return new RegExp(`^/api/cards/${id}/lists${suffix}$`);
}

function viewOf(db: DatabaseSync, reach: Reach, cardId: number): CardView {
  return cardViewWithinReach(reach, getCardView(db, cardId));
}

function senderOf({ db, env, processes, sends }: RouteContext) {
  return { db, env, processes, sends };
}

function requireWorkingTrue(working: boolean | undefined): void {
  if (working === false) {
    throw new HttpError(400, 'working can only be true: make another list the working one');
  }
}

export const planListRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: listRoute(''),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      addPlanList(db, cardId, requiredText(body, 'name'), authorOfReach(reach));
      return created(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'PATCH',
    pattern: listRoute(`/${id}`),
    changesData: true,
    access: ofCardWrite,
    handle: async (context) => {
      const { db, reach, params, body } = context;
      const cardId = numberParam(params, 0);
      const listId = numberParam(params, 1);
      const name = optionalNonEmptyText(body, 'name');
      const working = optionalBoolean(body, 'working');
      requireSomeChange({ name, working });
      requireWorkingTrue(working);
      const previous = getPlanList(db, cardId, workingListIdOf(db, cardId));
      inTransaction(db, () => {
        if (name !== undefined) renamePlanList(db, cardId, listId, name, authorOfReach(reach));
        if (working === true) setWorkingList(db, cardId, listId);
      });
      if (previous.id !== workingListIdOf(db, cardId)) {
        await tellSessionWorkingListChanged(senderOf(context), cardId, previous.name);
      }
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: listRoute(`/${id}/move`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      movePlanList(db, cardId, numberParam(params, 1), requiredPositiveInteger(body, 'to'));
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: listRoute(`/${id}`),
    changesData: true,
    access: ofCardWrite,
    handle: async (context) => {
      const { db, reach, params, query } = context;
      const cardId = numberParam(params, 0);
      const listId = numberParam(params, 1);
      const deletion = query.get('withSteps') === '1' ? 'with-steps' : 'only-if-empty';
      const wasWorking = workingListIdOf(db, cardId) === listId;
      deletePlanList(db, cardId, listId, deletion, authorOfReach(reach));
      if (wasWorking) await tellSessionWorkingListChanged(senderOf(context), cardId, null);
      return ok(viewOf(db, reach, cardId));
    },
  },
];
