import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionQuestion } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { SessionQuestionForm } from '../src/components/SessionQuestionForm.tsx';
import { fileFinderOf, type LinkedFile } from '../src/workbench/file-links.ts';

const cacheQuestion = 'Which database should the cache use?';
const platformQuestion = 'Which platforms should it run on?';

const question: SessionQuestion = {
  id: 7,
  sessionId: 's1',
  toolUseId: 'toolu_1',
  createdAt: '2026-12-04T10:00:00.000Z',
  questions: [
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
        { label: 'Windows', description: '' },
      ],
    },
  ],
};

function renderForm() {
  const onAnswer = vi.fn<(answers: Readonly<Record<string, string>>) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const onRelease = vi.fn();
  render(<SessionQuestionForm question={question} onAnswer={onAnswer} onRelease={onRelease} />);
  return { onAnswer, onRelease };
}

const group = (name: string) => screen.getByRole('group', { name: new RegExp(name) });
const answerButton = () => screen.getByRole('button', { name: 'Answer' });

describe('SessionQuestionForm', () => {
  it('offers radio buttons for a single choice and checkboxes for a multiple choice', () => {
    renderForm();
    expect(within(group(cacheQuestion)).getAllByRole('radio')).toHaveLength(3);
    expect(within(group(platformQuestion)).getAllByRole('checkbox')).toHaveLength(4);
    expect(screen.getByText('One file next to the app')).toBeTruthy();
  });

  it('keeps Answer disabled until every question has an answer', async () => {
    const user = userEvent.setup();
    renderForm();
    expect(answerButton()).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('radio', { name: /SQLite/ }));
    expect(answerButton()).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('checkbox', { name: 'Linux' }));
    expect(answerButton()).toHaveProperty('disabled', false);
    await user.click(screen.getByRole('checkbox', { name: 'Linux' }));
    expect(answerButton()).toHaveProperty('disabled', true);
  });

  it('answers with the chosen label and the checked labels joined in option order', async () => {
    const user = userEvent.setup();
    const { onAnswer } = renderForm();
    await user.click(screen.getByRole('radio', { name: /Redis/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Windows' }));
    await user.click(screen.getByRole('checkbox', { name: 'Linux' }));
    await user.click(answerButton());
    expect(onAnswer).toHaveBeenCalledWith({
      [cacheQuestion]: 'Redis',
      [platformQuestion]: 'Linux, Windows',
    });
  });

  it('answers with own text typed into the Other field instead of a label', async () => {
    const user = userEvent.setup();
    const { onAnswer } = renderForm();
    await user.click(screen.getByRole('radio', { name: /SQLite/ }));
    await user.type(
      screen.getByRole('textbox', { name: `Own answer to ${cacheQuestion}` }),
      'Postgres',
    );
    expect(screen.getByRole('radio', { name: /SQLite/ })).toHaveProperty('checked', false);
    expect(screen.getByRole('radio', { name: `Other answer to ${cacheQuestion}` })).toHaveProperty(
      'checked',
      true,
    );
    await user.type(
      screen.getByRole('textbox', { name: `Own answer to ${platformQuestion}` }),
      'BSD',
    );
    await user.click(screen.getByRole('checkbox', { name: 'macOS' }));
    await user.click(answerButton());
    expect(onAnswer).toHaveBeenCalledWith({
      [cacheQuestion]: 'Postgres',
      [platformQuestion]: 'macOS, BSD',
    });
  });

  it('does not count a chosen Other with an empty field as an answer', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('radio', { name: `Other answer to ${cacheQuestion}` }));
    await user.click(screen.getByRole('checkbox', { name: 'Linux' }));
    expect(answerButton()).toHaveProperty('disabled', true);
  });

  it('keeps Answer in the row under the questions, not placed over a corner like a compose button', () => {
    renderForm();
    expect(answerButton().classList.contains('compose-button')).toBe(false);
    expect(answerButton().parentElement?.firstElementChild).toBe(answerButton());
  });

  it('opens a file the question or an option names, without choosing the option', async () => {
    const user = userEvent.setup();
    const plan: LinkedFile = {
      id: 3,
      name: 'plan-form.html',
      dir: 'docs/design',
      path: '/work/app/docs/design/plan-form.html',
      size: 120,
      exists: true,
    };
    const open = vi.fn<(file: LinkedFile) => void>();
    const asking: SessionQuestion = {
      ...question,
      questions: [
        {
          question: 'Approve docs/design/plan-form.html?',
          header: 'Design',
          multiSelect: false,
          options: [
            { label: 'Approve', description: 'Ship plan-form.html as drawn' },
            { label: 'Redo', description: '' },
          ],
        },
      ],
    };
    render(
      <SessionQuestionForm
        question={asking}
        files={{ find: fileFinderOf([plan]), open }}
        onAnswer={() => Promise.resolve()}
        onRelease={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Open docs/design/plan-form.html' }));
    await user.click(screen.getByRole('button', { name: 'Open plan-form.html' }));
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith(plan);
    expect(screen.getByRole('radio', { name: /^Approve/ })).toHaveProperty('checked', false);
  });

  it('hands the question to the terminal', async () => {
    const user = userEvent.setup();
    const { onRelease, onAnswer } = renderForm();
    await user.click(screen.getByRole('button', { name: 'Answer in the terminal' }));
    expect(onRelease).toHaveBeenCalledOnce();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
