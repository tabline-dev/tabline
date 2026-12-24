import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PastQuestion } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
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

  it("draws the session's Markdown answer to your question as formatted text", async () => {
    const mine: PastQuestion = {
      ...asked,
      id: 3,
      askedBy: 'user',
      exchanges: [
        {
          question: 'What is left?',
          answer: '**Two things** left:\n\n- the `retry` worker\n- [docs](https://example.com)',
        },
      ],
    };
    render(<PastQuestionList questions={[mine]} />);
    await waitFor(() => {
      expect(screen.getByText('Two things').tagName).toBe('STRONG');
    });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toContain(
      'the retry worker',
    );
    expect(screen.getByText('retry').tagName).toBe('CODE');
    expect(screen.getByRole('link', { name: 'docs' }).getAttribute('href')).toBe(
      'https://example.com',
    );
  });

  it('keeps the answer you gave to a question of the session as plain text', () => {
    const theirs: PastQuestion = {
      ...asked,
      exchanges: [{ question: 'Which database?', answer: '**SQLite**' }],
    };
    render(<PastQuestionList questions={[theirs]} />);
    expect(rowOf('Which database?').textContent).toContain('**SQLite**');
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

  it('says a question of yours got no answer when the turn that took it ended first', () => {
    const mine: PastQuestion = {
      ...asked,
      askedBy: 'user',
      exchanges: [{ question: 'Why Redis?', answer: null, abandoned: true }],
    };
    render(<PastQuestionList questions={[mine]} />);
    expect(rowOf('Why Redis?').textContent).toContain('No answer: the turn ended first');
    expect(rowOf('Why Redis?').textContent).not.toContain("Waiting for the session's answer");
  });

  it('shows a thread of yours as one conversation, oldest first', () => {
    const thread: PastQuestion = {
      ...asked,
      askedBy: 'user',
      exchanges: [
        { question: 'Why Redis?', answer: 'Faster.' },
        { question: 'Faster than what?', answer: null },
      ],
    };
    render(<PastQuestionList questions={[thread]} />);
    const row = rowOf('Why Redis?');
    expect(row.open).toBe(true);
    expect(row.textContent).toMatch(
      /Faster\..*Faster than what\?.*Waiting for the session's answer/,
    );
    expect(screen.queryByText('Faster than what?')?.closest('details')).toBe(row);
  });

  it('sends a reply in the thread of an answered question of yours', async () => {
    const onReply = vi.fn(() => Promise.resolve());
    const mine: PastQuestion = {
      ...asked,
      id: 7,
      askedBy: 'user',
      exchanges: [{ question: 'Why Redis?', answer: 'Faster.' }],
    };
    render(<PastQuestionList questions={[mine]} onReply={onReply} />);
    const field = screen.getByRole('textbox', { name: 'Reply in the thread Why Redis?' });
    expect(document.activeElement).not.toBe(field);
    await userEvent.type(field, 'Than what?{Enter}');
    expect(onReply).toHaveBeenCalledWith(7, 'Than what?');
    await waitFor(() => {
      expect((field as HTMLInputElement).value).toBe('');
    });
  });

  it('offers no reply while the session has not answered, nor to questions the session asked', () => {
    const waiting: PastQuestion = {
      ...asked,
      id: 8,
      askedBy: 'user',
      exchanges: [{ question: 'Why Redis?', answer: null }],
    };
    render(<PastQuestionList questions={[waiting, asked]} onReply={vi.fn()} />);
    expect(screen.queryByRole('textbox', { name: /^Reply in the thread/ })).toBeNull();
  });
});
