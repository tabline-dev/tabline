import { existsSync, statSync } from 'node:fs';
import {
  attachSessionToCard,
  boardHeartbeatPath,
  boardIsRunning,
  createCard,
  ensureProject,
  fullAccess,
  getCardView,
  openSessionQuestion,
  questionReplyOf,
  recordQuestionAnswers,
  recordSession,
  setSessionState,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { cardViewWithinReach, type LimitedReach } from '../src/reach.ts';
import { startTestServer, type TestServer } from './harness.ts';

const sessionId = '0b8e5a52-7c1d-4a8e-9f00-3c1f2b6e1a01';
const cacheQuestion = 'Which database should the cache use?';
const platformQuestion = 'Which platforms should it run on?';

const questions = [
  {
    question: cacheQuestion,
    header: 'Cache',
    multiSelect: false,
    options: [
      { label: 'SQLite', description: 'One file next to the app' },
      { label: 'Redis', description: 'A separate server' },
    ],
  },
  {
    question: platformQuestion,
    header: 'Platforms',
    multiSelect: true,
    options: [
      { label: 'Linux', description: '' },
      { label: 'macOS', description: '' },
    ],
  },
];

function askedOnCard(server: TestServer): number {
  const project = ensureProject(server.seed, '/work/app');
  const card = createCard(server.seed, {
    projectId: project.id,
    title: 'Pick a cache',
    createdBy: 'user',
  });
  recordSession(server.seed, {
    id: sessionId,
    projectId: project.id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  attachSessionToCard(server.seed, sessionId, card.id);
  setSessionState(server.seed, sessionId, 'working');
  return openSessionQuestion(server.seed, { sessionId, toolUseId: 'toolu_1', questions });
}

const answerPath = (questionId: number) =>
  `/api/sessions/${sessionId}/questions/${String(questionId)}/answer`;
const releasePath = (questionId: number) =>
  `/api/sessions/${sessionId}/questions/${String(questionId)}/release`;

describe('the question of a card session', () => {
  it('shows its past questions only to a device that sees the session', async () => {
    const server = await startTestServer();
    askedOnCard(server);
    recordQuestionAnswers(
      server.seed,
      { sessionId, toolUseId: 'toolu_1', questions },
      { [cacheQuestion]: 'SQLite' },
    );
    const view = getCardView(server.seed, 1);
    const reachOf = (sessionIds: readonly string[]): LimitedReach => ({
      kind: 'limited',
      deviceId: 1,
      permissions: fullAccess,
      cardIds: new Set([1]),
      sessionIds: new Set(sessionIds),
    });
    expect(cardViewWithinReach(reachOf([sessionId]), view).pastQuestions).toHaveLength(1);
    expect(cardViewWithinReach(reachOf([]), view).pastQuestions).toEqual([]);
  });

  it('comes with the card view while it waits for an answer', async () => {
    const server = await startTestServer();
    const questionId = askedOnCard(server);
    const { body } = await server.api('GET', '/api/cards/1');
    expect(body).toMatchObject({
      question: { id: questionId, sessionId, toolUseId: 'toolu_1', questions },
    });
  });

  it('is not shown once its session has ended', async () => {
    const server = await startTestServer();
    askedOnCard(server);
    setSessionState(server.seed, sessionId, 'ended');
    expect((await server.api('GET', '/api/cards/1')).body).toMatchObject({ question: null });
  });

  it('stores a chosen label, joined labels and own text as the answers', async () => {
    const server = await startTestServer();
    const questionId = askedOnCard(server);
    const answers = { [cacheQuestion]: 'Postgres', [platformQuestion]: 'Linux, macOS' };
    const response = await server.api('POST', answerPath(questionId), { answers });
    expect(response).toEqual({ status: 200, body: { questionId, answers } });
    expect(questionReplyOf(server.seed, questionId)).toEqual({
      kind: 'answered',
      questions,
      answers,
    });
    expect((await server.api('GET', '/api/cards/1')).body).toMatchObject({ question: null });
  });

  it.each([
    ['answers that are not an object', { answers: ['SQLite'] }],
    [
      'an answer that is not text',
      { answers: { [cacheQuestion]: 1, [platformQuestion]: 'Linux' } },
    ],
    ['a question left unanswered', { answers: { [cacheQuestion]: 'SQLite' } }],
    ['a blank answer', { answers: { [cacheQuestion]: '  ', [platformQuestion]: 'Linux' } }],
    [
      'a question the session did not ask',
      { answers: { [cacheQuestion]: 'SQLite', [platformQuestion]: 'Linux', Other: 'yes' } },
    ],
  ])('refuses %s', async (_case, body) => {
    const server = await startTestServer();
    const questionId = askedOnCard(server);
    expect((await server.api('POST', answerPath(questionId), body)).status).toBe(400);
    expect(questionReplyOf(server.seed, questionId)).toEqual({ kind: 'waiting' });
  });

  it('refuses a second answer to the same question', async () => {
    const server = await startTestServer();
    const questionId = askedOnCard(server);
    const answers = { [cacheQuestion]: 'SQLite', [platformQuestion]: 'Linux' };
    await server.api('POST', answerPath(questionId), { answers });
    expect((await server.api('POST', answerPath(questionId), { answers })).status).toBe(409);
  });

  it('answers 404 for a question of another session', async () => {
    const server = await startTestServer();
    const questionId = askedOnCard(server);
    const otherSession = '0b8e5a52-7c1d-4a8e-9f00-3c1f2b6e1a02';
    const response = await server.api(
      'POST',
      `/api/sessions/${otherSession}/questions/${String(questionId)}/answer`,
      { answers: { [cacheQuestion]: 'SQLite', [platformQuestion]: 'Linux' } },
    );
    expect(response.status).toBe(404);
  });

  it('hands the question back to the terminal on release', async () => {
    const server = await startTestServer();
    const questionId = askedOnCard(server);
    expect(await server.api('POST', releasePath(questionId))).toEqual({
      status: 200,
      body: { questionId, released: true },
    });
    expect(questionReplyOf(server.seed, questionId)).toEqual({ kind: 'released' });
    expect((await server.api('POST', releasePath(questionId))).status).toBe(409);
  });
});

describe('the board heartbeat', () => {
  it('tells hooks the board runs while it is up and is removed when it stops', async () => {
    const server = await startTestServer();
    expect(boardIsRunning(server.home)).toBe(true);
    expect(statSync(boardHeartbeatPath(server.home)).isFile()).toBe(true);
    await server.close();
    expect(existsSync(boardHeartbeatPath(server.home))).toBe(false);
    expect(boardIsRunning(server.home)).toBe(false);
  });
});
