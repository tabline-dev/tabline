import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PlanItem, SessionQuestion } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { PlanChecklist } from '../src/components/PlanChecklist.tsx';
import { SessionQuestionForm } from '../src/components/SessionQuestionForm.tsx';
import { noSubstepActions } from './substep-actions.ts';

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

  it('hands the question to the terminal', async () => {
    const user = userEvent.setup();
    const { onRelease, onAnswer } = renderForm();
    await user.click(screen.getByRole('button', { name: 'Answer in the terminal' }));
    expect(onRelease).toHaveBeenCalledOnce();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

function step(position: number, text: string, overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    id: position * 10,
    cardId: 1,
    listId: 1,
    position,
    text,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
    ...overrides,
  };
}

function renderPlan(items: readonly PlanItem[]) {
  render(
    <PlanChecklist
      items={items}
      sendable
      question={<p data-testid="question">The session asks</p>}
      onSend={vi.fn()}
      onAsk={vi.fn(() => Promise.resolve())}
      onToggle={vi.fn()}
      onSetStatus={vi.fn()}
      onAdd={vi.fn(() => Promise.resolve())}
      onRename={vi.fn()}
      onMove={vi.fn()}
      onDelete={vi.fn()}
      onToggleSteps={vi.fn()}
      onSetStepStatuses={vi.fn()}
      substepActions={noSubstepActions()}
      onDeleteSteps={vi.fn()}
    />,
  );
}

describe('the session question in the plan', () => {
  it('sits on the step in progress', () => {
    renderPlan([
      step(1, 'Reproduce', { done: true, startedAt: '2026-12-04T09:00:00.000Z' }),
      step(2, 'Patch', { startedAt: '2026-12-04T09:30:00.000Z' }),
      step(3, 'Test'),
    ]);
    const shown = screen.getByTestId('question');
    expect(shown.closest('[data-step-id]')?.getAttribute('data-step-id')).toBe('20');
  });

  it('sits at the top of the plan when no step is in progress', () => {
    renderPlan([step(1, 'Reproduce', { done: true }), step(2, 'Patch')]);
    const shown = screen.getByTestId('question');
    expect(shown.closest('[data-step-id]')).toBeNull();
    expect(shown.parentElement?.firstElementChild).toBe(shown);
  });
});
