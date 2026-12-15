import type { DatabaseSync } from 'node:sqlite';
import {
  addSubstep,
  type CardView,
  deleteSubstep,
  editSubstep,
  getCardView,
  type ItemPlacement,
  inTransaction,
  moveSubstep,
  restoreSubstep,
  setSubstepDone,
  substepPositionBeside,
} from '@tracker/core';
import {
  itemPlacementOf,
  numberParam,
  optionalBoolean,
  optionalNonEmptyText,
  optionalRequestId,
  requiredText,
  requireSomeChange,
} from './fields.ts';
import { HttpError } from './http-json.ts';
import { authorOfReach, cardViewWithinReach, type Reach } from './reach.ts';
import { created, ok, type Route } from './routes.ts';

const id = '([1-9][0-9]{0,14})';
const ofCardWrite = { cardWrite: 0 } as const;

function viewOf(db: DatabaseSync, reach: Reach, cardId: number): CardView {
  return cardViewWithinReach(reach, getCardView(db, cardId));
}

function substepRoute(suffix: string): RegExp {
  return new RegExp(`^/api/cards/${id}/substeps/${id}${suffix}$`);
}

function positionOfPlacement(
  db: DatabaseSync,
  cardId: number,
  substepId: number,
  placement: ItemPlacement,
): number {
  if (placement.to !== undefined) return placement.to;
  const side = placement.before === undefined ? 'after' : 'before';
  const anchorId = placement.before ?? placement.after;
  if (anchorId === substepId) throw new HttpError(400, `${side} must name another sub-step`);
  return substepPositionBeside(db, cardId, substepId, anchorId, side);
}

export const substepRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: new RegExp(`^/api/cards/${id}/items/${id}/substeps$`),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      addSubstep(
        db,
        cardId,
        numberParam(params, 1),
        requiredText(body, 'text'),
        authorOfReach(reach),
        optionalRequestId(body, 'requestId') ?? null,
      );
      return created(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'PATCH',
    pattern: substepRoute(''),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const substepId = numberParam(params, 1);
      const text = optionalNonEmptyText(body, 'text');
      const done = optionalBoolean(body, 'done');
      requireSomeChange({ text, done });
      inTransaction(db, () => {
        if (text !== undefined) editSubstep(db, cardId, substepId, text, authorOfReach(reach));
        if (done !== undefined) setSubstepDone(db, cardId, substepId, done, authorOfReach(reach));
      });
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: substepRoute('/move'),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params, body }) => {
      const cardId = numberParam(params, 0);
      const substepId = numberParam(params, 1);
      const placement = itemPlacementOf(body);
      inTransaction(db, () => {
        moveSubstep(
          db,
          cardId,
          substepId,
          positionOfPlacement(db, cardId, substepId, placement),
          authorOfReach(reach),
        );
      });
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'DELETE',
    pattern: substepRoute(''),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params }) => {
      const cardId = numberParam(params, 0);
      deleteSubstep(db, cardId, numberParam(params, 1), authorOfReach(reach));
      return ok(viewOf(db, reach, cardId));
    },
  },
  {
    method: 'POST',
    pattern: substepRoute('/restore'),
    changesData: true,
    access: ofCardWrite,
    handle: ({ db, reach, params }) => {
      const cardId = numberParam(params, 0);
      restoreSubstep(db, cardId, numberParam(params, 1), authorOfReach(reach));
      return ok(viewOf(db, reach, cardId));
    },
  },
];
