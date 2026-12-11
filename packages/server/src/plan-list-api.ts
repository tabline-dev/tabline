import type { DatabaseSync } from 'node:sqlite';
import {
  addPlanList,
  type CardView,
  deletePlanList,
  getCardView,
  inTransaction,
  movePlanList,
  renamePlanList,
  setWorkingList,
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
import { cardViewWithinReach, type Reach } from './reach.ts';
import { created, ok, type Route } from './routes.ts';

const id = '([1-9][0-9]{0,14})';
const ofCardWrite = { cardWrite: 0 } as const;

function listRoute(suffix: string): RegExp {
  return new RegExp(`^/api/cards/${id}/lists${suffix}$`);
}

function viewOf(db: DatabaseSync, reach: Reach, cardId: number): CardView {
  return cardViewWithinReach(reach, getCardView(db, cardId));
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
      addPlanList(db, cardId, requiredText(body, 'name'));
      return created(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'PATCH',
    pattern: listRoute(`/${id}`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const listId = numberParam(params, 1);
      const name = optionalNonEmptyText(body, 'name');
      const working = optionalBoolean(body, 'working');
      requireSomeChange({ name, working });
      requireWorkingTrue(working);
      inTransaction(db, () => {
        if (name !== undefined) renamePlanList(db, cardId, listId, name);
        if (working === true) setWorkingList(db, cardId, listId);
      });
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
    handle: ({ db, reach, params, query }) => {
      const cardId = numberParam(params, 0);
      const deletion = query.get('withSteps') === '1' ? 'with-steps' : 'only-if-empty';
      deletePlanList(db, cardId, numberParam(params, 1), deletion);
      return ok(viewOf(db, reach, cardId));
    },
  },
];
