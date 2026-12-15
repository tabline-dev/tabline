import { render, screen, within } from '@testing-library/react';
import type { PastQuestion } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { QuestionHistory } from '../src/components/PastQuestions.tsx';

const asked: PastQuestion = {
  id: 1,
  sessionId: 's1',
  itemId: null,
  askedAt: '2026-12-15T09:00:00.000Z',
  exchanges: [
    { question: 'Which database?', answer: 'SQLite' },
    { question: 'Which platforms?', answer: null },
  ],
};

describe('QuestionHistory', () => {
  it('lists each question with its answer, and says when no answer was recorded', () => {
    render(<QuestionHistory questions={[asked]} steps={[]} />);
    expect(screen.getByText('Questions (1)')).toBeDefined();
    const row = within(screen.getByRole('listitem', { hidden: true }));
    expect(row.getByText('SQLite')).toBeDefined();
    expect(row.getByText('No answer recorded')).toBeDefined();
  });

  it('says that nothing was asked', () => {
    render(<QuestionHistory questions={[]} steps={[]} />);
    expect(screen.getByText('No session has asked a question on this card.')).toBeDefined();
  });
});
