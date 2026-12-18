import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PastQuestion } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { PastQuestionList } from '../src/components/PastQuestions.tsx';

const asked: PastQuestion = {
  id: 1,
  sessionId: 's1',
  askedBy: 'session',
  itemId: 10,
  askedAt: '2026-12-15T09:00:00.000Z',
  exchanges: [
    { question: 'Which database?', answer: 'SQLite' },
    { question: 'Which platforms?', answer: null },
  ],
};

function rowOf(question: string): HTMLDetailsElement {
  const row = screen.getByText(question).closest('details');
  if (row === null) throw new Error(`"${question}" has no row to open`);
  return row;
}

describe('PastQuestionList', () => {
  it('keeps several questions folded and opens only the one that is clicked', async () => {
    render(<PastQuestionList questions={[asked]} />);
    expect(rowOf('Which database?').open).toBe(false);
    expect(rowOf('Which platforms?').open).toBe(false);
    await userEvent.click(screen.getByText('Which database?'));
    expect(rowOf('Which database?').open).toBe(true);
    expect(rowOf('Which platforms?').open).toBe(false);
  });

  it('shows the answer of a lone question without another click', () => {
    const lone = { ...asked, exchanges: asked.exchanges.slice(0, 1) };
    render(<PastQuestionList questions={[lone]} />);
    expect(rowOf('Which database?').open).toBe(true);
  });

  it('says when no answer was recorded', () => {
    render(<PastQuestionList questions={[asked]} />);
    expect(rowOf('Which platforms?').textContent).toContain('No answer recorded');
  });

  it('says which side asked each question', () => {
    const mine: PastQuestion = {
      ...asked,
      id: 2,
      askedBy: 'user',
      exchanges: [{ question: 'Why Redis?', answer: 'Faster.' }],
    };
    render(<PastQuestionList questions={[mine, asked]} />);
    expect(rowOf('Why Redis?').textContent).toContain('You asked');
    expect(rowOf('Which database?').textContent).toContain('Session asked');
  });

  it('says a question of yours still waits for the session to answer', () => {
    const mine: PastQuestion = {
      ...asked,
      askedBy: 'user',
      exchanges: [{ question: 'Why Redis?', answer: null }],
    };
    render(<PastQuestionList questions={[mine]} />);
    expect(rowOf('Why Redis?').textContent).toContain("Waiting for the session's answer");
    expect(rowOf('Why Redis?').textContent).not.toContain('No answer recorded');
  });
});
