import { answerSessionQuestion, releaseSessionQuestion } from '@tracker/core';
import { numberParam, sessionIdParam } from './fields.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { ok, type Route } from './routes.ts';

const questionRoute = (action: string) =>
  new RegExp(`^/api/sessions/([^/]+)/questions/([1-9][0-9]{0,14})/${action}$`);

function answersOf(body: JsonObject): Record<string, string> {
  const answers = body['answers'];
  if (typeof answers !== 'object' || answers === null || Array.isArray(answers)) {
    throw new HttpError(400, 'answers must be an object of question to answer');
  }
  const entries = Object.entries(answers);
  if (!entries.every((entry): entry is [string, string] => typeof entry[1] === 'string')) {
    throw new HttpError(400, 'Every answer must be a string');
  }
  return Object.fromEntries(entries);
}

export const questionRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: questionRoute('answer'),
    changesData: true,
    access: { session: 0 },
    handle: ({ db, params, body }) => {
      const sessionId = sessionIdParam(params, 0, 'session');
      const questionId = numberParam(params, 1);
      const answers = answerSessionQuestion(db, sessionId, questionId, answersOf(body));
      return ok({ questionId, answers });
    },
  },
  {
    method: 'POST',
    pattern: questionRoute('release'),
    changesData: true,
    access: { session: 0 },
    handle: ({ db, params }) => {
      const sessionId = sessionIdParam(params, 0, 'session');
      const questionId = numberParam(params, 1);
      releaseSessionQuestion(db, sessionId, questionId);
      return ok({ questionId, released: true });
    },
  },
];
