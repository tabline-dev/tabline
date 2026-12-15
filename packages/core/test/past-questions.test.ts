import { describe, expect, it } from 'vitest';
import { getCardView } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import { setPlanItemDone, startPlanItem } from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import {
  answerSessionQuestion,
  openSessionQuestion,
  pastQuestionsOfCard,
  recordQuestionAnswers,
  settleQuestionOfToolUse,
} from '../src/session-questions.ts';
import { attachSessionToCard, recordSession } from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const questions = [{ question: 'Which database?', header: '', options: [{ label: 'SQLite' }] }];

function sessionOnCard() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, {
    projectId: project.id,
    title: 'Pick a cache',
    createdBy: 'user',
    items: ['Compare', 'Build'],
  });
  recordSession(db, {
    id: sessionId,
    projectId: project.id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  attachSessionToCard(db, sessionId, card.id);
  const stepId = (position: number) =>
    getCardView(db, card.id).items.find((item) => item.position === position)?.id;
  return { db, cardId: card.id, stepId };
}

describe('the past questions of a card', () => {
  it('keeps the answer with the step that was in work, after the step is done', () => {
    const { db, cardId, stepId } = sessionOnCard();
    startPlanItem(db, cardId, 2);
    const questionId = openSessionQuestion(db, { sessionId, toolUseId: 't1', questions });
    expect(pastQuestionsOfCard(db, cardId)).toEqual([]);
    answerSessionQuestion(db, sessionId, questionId, { 'Which database?': 'SQLite' });
    setPlanItemDone(db, cardId, 2, true, 'user');
    expect(getCardView(db, cardId).pastQuestions).toMatchObject([
      {
        id: questionId,
        itemId: stepId(2),
        exchanges: [{ question: 'Which database?', answer: 'SQLite' }],
      },
    ]);
  });

  it('keeps an answer given in the terminal, whether or not the card showed the question', () => {
    const { db, cardId } = sessionOnCard();
    openSessionQuestion(db, { sessionId, toolUseId: 't1', questions });
    settleQuestionOfToolUse(db, 't1');
    const given = { 'Which database?': 'Redis' };
    recordQuestionAnswers(db, { sessionId, toolUseId: 't1', questions }, given);
    recordQuestionAnswers(db, { sessionId, toolUseId: 't2', questions }, given);
    const past = pastQuestionsOfCard(db, cardId);
    expect(past.map((asked) => asked.exchanges[0]?.answer)).toEqual(['Redis', 'Redis']);
    expect(past.map((asked) => asked.itemId)).toEqual([null, null]);
    expect(getCardView(db, cardId).question).toBeNull();
  });

  it('shows a question that was dismissed as one without an answer', () => {
    const { db, cardId } = sessionOnCard();
    openSessionQuestion(db, { sessionId, toolUseId: 't1', questions });
    settleQuestionOfToolUse(db, 't1');
    expect(pastQuestionsOfCard(db, cardId)[0]?.exchanges[0]?.answer).toBeNull();
  });
});
