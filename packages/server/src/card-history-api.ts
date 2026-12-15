import { cardEventPage, cardHistory, deviceNamesOnCard } from '@tracker/core';
import type { CardHistoryPage } from '@tracker/core/types';
import { numberParam } from './fields.ts';
import { HttpError } from './http-json.ts';
import { ok, type Route } from './routes.ts';

function olderThanOf(query: URLSearchParams): number | undefined {
  const value = query.get('olderThan');
  if (value === null) return undefined;
  if (!/^[1-9][0-9]{0,14}$/.test(value)) {
    throw new HttpError(400, 'olderThan must be a positive whole number');
  }
  return Number(value);
}

export const cardHistoryRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/cards\/([1-9][0-9]{0,14})\/history$/,
    changesData: false,
    access: { card: 0 },
    handle: ({ db, reach, params, query }) => {
      const cardId = numberParam(params, 0);
      const olderThan = olderThanOf(query);
      const events = cardHistory(db, cardId, {
        ...(olderThan === undefined ? {} : { olderThan }),
        withoutSubjects: reach.kind === 'limited' ? ['session'] : [],
      });
      const page: CardHistoryPage = {
        events,
        hasOlder: events.length === cardEventPage,
        deviceNames: deviceNamesOnCard(db, cardId),
      };
      return ok(page);
    },
  },
];
