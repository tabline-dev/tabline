import { describe, expect, it } from 'vitest';
import { getCardView } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import { ensureProject } from '../src/projects.ts';
import { openSessionQuestion, settleQuestionOfToolUse } from '../src/session-questions.ts';
import { attachSessionToCard, recordSession } from '../src/sessions.ts';
import {
  abandonStepQuestions,
  answerStepQuestions,
  forgetStepQuestion,
  receiveStepQuestions,
  recordStepQuestion,
  stepAnswerLimit,
  stepQuestionsOfCard,
  stepQuestionThread,
} from '../src/step-questions.ts';
import { addSubstep } from '../src/substeps.ts';
import { tempDatabase } from './temp-database.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const otherSessionId = '9f8e7d6c-9f8e-4d6c-8f8e-7d6c9f8e7d6c';

function sessionOnCard() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, {
    projectId: project.id,
    title: 'Pick a cache',
    createdBy: 'user',
    items: ['Compare', 'Build'],
  });
  for (const id of [sessionId, otherSessionId]) {
    recordSession(db, {
      id,
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    attachSessionToCard(db, id, card.id);
  }
  const stepId = (position: number) => {
    const step = getCardView(db, card.id).items.find((item) => item.position === position);
    if (step === undefined) throw new Error(`No step ${String(position)}`);
    return step.id;
  };
  return { db, cardId: card.id, stepId };
}

function askAbout(
  setup: ReturnType<typeof sessionOnCard>,
  position: number,
  question: string,
  received = true,
): number {
  const prompt = `Question about step ${String(position)}: ${question}`;
  const id = recordStepQuestion(setup.db, {
    cardId: setup.cardId,
    itemId: setup.stepId(position),
    sessionId,
    question,
    prompt,
  });
  if (received) receiveStepQuestions(setup.db, sessionId, prompt);
  return id;
}

describe('the questions the user asks about a step', () => {
  it('lists a question that has no answer yet under its step, as asked by the user', () => {
    const setup = sessionOnCard();
    const id = askAbout(setup, 2, 'Why Redis?');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)).toMatchObject([
      {
        id,
        sessionId,
        itemId: setup.stepId(2),
        askedBy: 'user',
        exchanges: [{ question: 'Why Redis?', answer: null }],
      },
    ]);
  });

  it('takes the closing reply of the turn as the answer of every question the session received', () => {
    const setup = sessionOnCard();
    askAbout(setup, 1, 'Which one is faster?');
    askAbout(setup, 2, 'Why Redis?');
    expect(answerStepQuestions(setup.db, sessionId, 'Redis is faster.')).toBe(true);
    expect(
      stepQuestionsOfCard(setup.db, setup.cardId).map((asked) => asked.exchanges[0]?.answer),
    ).toEqual(['Redis is faster.', 'Redis is faster.']);
  });

  it('keeps the first answer when a later turn stops', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?');
    answerStepQuestions(setup.db, sessionId, 'Redis is faster.');
    expect(answerStepQuestions(setup.db, sessionId, 'Done with the build.')).toBe(false);
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges[0]?.answer).toBe(
      'Redis is faster.',
    );
  });

  it('waits for the prompt that carries a question queued while the session worked', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?', false);
    answerStepQuestions(setup.db, sessionId, 'Finished the other request.');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges[0]?.answer).toBeNull();
    expect(receiveStepQuestions(setup.db, sessionId, 'Something else')).toBe(false);
    expect(
      receiveStepQuestions(setup.db, sessionId, 'Earlier text\nQuestion about step 2: Why Redis?'),
    ).toBe(true);
    answerStepQuestions(setup.db, sessionId, 'Redis is faster.');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges[0]?.answer).toBe(
      'Redis is faster.',
    );
  });

  it('takes no reply as the answer before the prompt carrying the question is submitted', () => {
    const setup = sessionOnCard();
    askAbout(setup, 1, 'Which one is faster?', false);
    askAbout(setup, 2, 'Why Redis?');
    answerStepQuestions(setup.db, sessionId, 'Redis is faster.');
    expect(
      stepQuestionsOfCard(setup.db, setup.cardId).map((asked) => asked.exchanges[0]?.answer),
    ).toEqual(['Redis is faster.', null]);
  });

  it('closes a taken question without an answer when its turn ends unanswered, so a later reply is not its answer', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?');
    expect(abandonStepQuestions(setup.db, sessionId)).toBe(true);
    answerStepQuestions(setup.db, sessionId, 'The tests pass.');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges).toEqual([
      { question: 'Why Redis?', answer: null, abandoned: true },
    ]);
  });

  it('leaves a question that waits in the queue open when the turn in work ends unanswered', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?', false);
    expect(abandonStepQuestions(setup.db, sessionId)).toBe(false);
    receiveStepQuestions(setup.db, sessionId, 'Question about step 2: Why Redis?');
    answerStepQuestions(setup.db, sessionId, 'Redis is faster.');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges[0]?.answer).toBe(
      'Redis is faster.',
    );
  });

  it('forgets a question that never reached the session', () => {
    const setup = sessionOnCard();
    forgetStepQuestion(setup.db, askAbout(setup, 2, 'Why Redis?', false));
    expect(stepQuestionsOfCard(setup.db, setup.cardId)).toEqual([]);
  });

  it('leaves the questions of another session unanswered', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?');
    answerStepQuestions(setup.db, otherSessionId, 'Unrelated.');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges[0]?.answer).toBeNull();
  });

  it('keeps a long answer whole up to its limit', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?');
    answerStepQuestions(setup.db, sessionId, 'a'.repeat(stepAnswerLimit + 10));
    expect(stepQuestionsOfCard(setup.db, setup.cardId)[0]?.exchanges[0]?.answer).toHaveLength(
      stepAnswerLimit,
    );
  });

  it('shows the questions of both sides on the card view, the newest first', async () => {
    const setup = sessionOnCard();
    openSessionQuestion(setup.db, {
      sessionId,
      toolUseId: 't1',
      questions: [{ question: 'Which database?', header: '', options: [{ label: 'SQLite' }] }],
    });
    settleQuestionOfToolUse(setup.db, 't1');
    await new Promise((resolve) => setTimeout(resolve, 5));
    askAbout(setup, 2, 'Why Redis?');
    expect(
      getCardView(setup.db, setup.cardId).pastQuestions.map((asked) => [
        asked.askedBy,
        asked.exchanges[0]?.question,
      ]),
    ).toEqual([
      ['user', 'Why Redis?'],
      ['session', 'Which database?'],
    ]);
  });

  it('folds a reply into the thread of the question it follows, in the order asked', () => {
    const setup = sessionOnCard();
    const first = askAbout(setup, 2, 'Why Redis?');
    answerStepQuestions(setup.db, sessionId, 'Redis is faster.');
    recordStepQuestion(setup.db, {
      cardId: setup.cardId,
      itemId: setup.stepId(2),
      sessionId,
      question: 'Faster than what?',
      prompt: 'Follow-up: Faster than what?',
      threadId: first,
    });
    receiveStepQuestions(setup.db, sessionId, 'Follow-up: Faster than what?');
    answerStepQuestions(setup.db, sessionId, 'Than Memcached.');
    expect(stepQuestionsOfCard(setup.db, setup.cardId)).toMatchObject([
      {
        id: first,
        exchanges: [
          { question: 'Why Redis?', answer: 'Redis is faster.' },
          { question: 'Faster than what?', answer: 'Than Memcached.' },
        ],
      },
    ]);
  });

  it('names every step a question about several steps is about', () => {
    const setup = sessionOnCard();
    const about = {
      cardId: setup.cardId,
      itemId: setup.stepId(1),
      otherItemIds: [setup.stepId(2)],
      sessionId,
    };
    const first = recordStepQuestion(setup.db, {
      ...about,
      question: 'In what order?',
      prompt: 'p',
    });
    recordStepQuestion(setup.db, {
      ...about,
      question: 'And why?',
      prompt: 'q',
      threadId: first,
    });
    const thread = {
      id: first,
      itemId: setup.stepId(1),
      otherItemIds: [setup.stepId(2)],
      exchanges: [{ question: 'In what order?' }, { question: 'And why?' }],
    };
    expect(stepQuestionsOfCard(setup.db, setup.cardId)).toMatchObject([thread]);
    expect(stepQuestionThread(setup.db, setup.cardId, first)).toMatchObject(thread);
  });

  it('names the sub-step a question is about', () => {
    const setup = sessionOnCard();
    const itemId = setup.stepId(2);
    const substepId = addSubstep(setup.db, setup.cardId, itemId, 'Schema', 'user').id;
    recordStepQuestion(setup.db, {
      cardId: setup.cardId,
      itemId,
      substepId,
      sessionId,
      question: 'Which table?',
      prompt: 'p',
    });
    expect(stepQuestionsOfCard(setup.db, setup.cardId)).toMatchObject([{ itemId, substepId }]);
  });

  it('finds the thread a reply follows only on its own card', () => {
    const setup = sessionOnCard();
    const first = askAbout(setup, 2, 'Why Redis?');
    expect(stepQuestionThread(setup.db, setup.cardId, first)).toMatchObject({
      id: first,
      itemId: setup.stepId(2),
      exchanges: [{ question: 'Why Redis?', answer: null }],
    });
    expect(stepQuestionThread(setup.db, setup.cardId + 1, first)).toBeUndefined();
  });

  it('goes away with its card', () => {
    const setup = sessionOnCard();
    askAbout(setup, 2, 'Why Redis?');
    setup.db.prepare('DELETE FROM card WHERE id = ?').run(setup.cardId);
    expect(stepQuestionsOfCard(setup.db, setup.cardId)).toEqual([]);
  });
});
