import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PastQuestion, PlanItem, Substep } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { PlanChecklist } from '../src/components/PlanChecklist.tsx';
import { latestRecognition, offerSpeechRecognition } from './fake-recognition.ts';
import { emulateTouchScreen } from './screen-width.ts';
import { noSubstepActions } from './substep-actions.ts';

function substep(position: number, text: string, done = false): Substep {
  return {
    id: 100 + position,
    stepId: 10,
    position,
    text,
    done,
    doneAt: done ? '2026-12-15T10:00:00.000Z' : null,
    doneBy: done ? 'user' : null,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  };
}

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
    doneUnseen: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
    ...overrides,
  };
}

const withSubsteps = step(1, 'Build', {
  substeps: [substep(1, 'Schema', true), substep(2, 'Routes'), substep(3, 'Screen')],
});

function renderSteps(
  items: readonly PlanItem[] = [withSubsteps, step(2, 'Ship')],
  sendable = true,
  pastQuestions: readonly PastQuestion[] = [],
) {
  const actions = noSubstepActions();
  const onMove = vi.fn();
  const onToggle = vi.fn();
  const onAsk = vi.fn(() => Promise.resolve());
  render(
    <PlanChecklist
      items={items}
      sendable={sendable}
      onSetStatus={vi.fn()}
      onSend={vi.fn()}
      onAsk={onAsk}
      pastQuestions={pastQuestions}
      onAskSteps={vi.fn(() => Promise.resolve())}
      onToggle={onToggle}
      onAdd={vi.fn(() => Promise.resolve())}
      onRename={vi.fn()}
      onMove={onMove}
      onDelete={vi.fn()}
      substepActions={actions}
      onToggleSteps={vi.fn()}
      onSetStepStatuses={vi.fn()}
      onDeleteSteps={vi.fn()}
    />,
  );
  return { actions, onAsk, onMove, onToggle };
}

function substepRows(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.substep')];
}

describe('asking about a sub-step', () => {
  const asked: PastQuestion = {
    id: 5,
    sessionId: 's1',
    askedBy: 'user',
    itemId: 10,
    substepId: 101,
    askedAt: '2026-12-15T09:00:00.000Z',
    exchanges: [{ question: 'Which table?', answer: 'Users.' }],
  };

  it('opens a field under the sub-step, done or not, and sends the question about it', async () => {
    const { actions } = renderSteps();
    for (const [id, text] of [
      [101, 'Schema'],
      [102, 'Routes'],
    ] as const) {
      await userEvent.click(screen.getByRole('button', { name: `Ask about sub-step ${text}` }));
      const field = screen.getByRole('textbox', { name: `Question about sub-step ${text}` });
      expect(document.activeElement).toBe(field);
      await userEvent.type(field, 'Which one?{Enter}');
      expect(actions.onAsk).toHaveBeenLastCalledWith(10, id, 'Which one?');
      expect(screen.queryByRole('textbox', { name: `Question about sub-step ${text}` })).toBeNull();
    }
  });

  it('keeps the thread under the sub-step, not under its step, and continues it there', async () => {
    const { onAsk } = renderSteps(undefined, true, [asked]);
    expect(screen.queryByRole('button', { name: '1 question, step Build' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '1 question, sub-step Schema' }));
    const row = substepRows()[0];
    if (row === undefined) throw new Error('no sub-step');
    expect(within(row).getByText('Users.')).toBeDefined();
    await userEvent.type(
      within(row).getByRole('textbox', { name: 'Reply in the thread Which table?' }),
      'Why?{Enter}',
    );
    expect(onAsk).toHaveBeenCalledWith(10, 'Why?', 5);
  });

  it('shows the thread of a deleted sub-step under its step', () => {
    renderSteps(undefined, true, [{ ...asked, substepId: 999 }]);
    expect(screen.getByRole('button', { name: '1 question, step Build' })).toBeDefined();
  });

  it('says why nothing can be asked while no session is live', async () => {
    renderSteps(undefined, false);
    const ask = screen.getByRole('button', { name: 'Ask about sub-step Routes' });
    expect(ask.title).toBe('Start or open the session first');
    await userEvent.click(ask);
    expect(screen.queryByRole('textbox', { name: /^Question about/ })).toBeNull();
  });
});

describe('sub-steps on the board', () => {
  it('show under an open step with their numbers and a count of the done ones', () => {
    renderSteps();
    expect(substepRows().map((row) => row.querySelector('.step-number')?.textContent)).toEqual([
      '1.1',
      '1.2',
      '1.3',
    ]);
    expect(screen.getByRole('button', { name: '1 of 3 sub-steps done, step Build' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /sub-steps done, step Ship/ })).toBeNull();
  });

  it('hide and show again by a click on the count', async () => {
    renderSteps();
    const count = screen.getByRole('button', { name: /sub-steps done/ });
    await userEvent.click(count);
    expect(substepRows()).toHaveLength(0);
    await userEvent.click(count);
    expect(substepRows()).toHaveLength(3);
  });

  it('fold away under a done step, whose count stands out while some are left open', () => {
    renderSteps([
      { ...withSubsteps, done: true, doneAt: '2026-12-15T10:00:00.000Z', doneBy: 'user' },
    ]);
    expect(substepRows()).toHaveLength(0);
    expect(screen.getByRole('button', { name: /sub-steps done/ }).className.split(' ')).toContain(
      'substep-count-left-open',
    );
  });

  it('are checked without checking their step', async () => {
    const { actions, onToggle } = renderSteps();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Routes' }));
    expect(actions.onToggle).toHaveBeenCalledWith(102, true);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('are added one after another in a field that stays open until Escape', async () => {
    const { actions } = renderSteps();
    await userEvent.click(screen.getByRole('button', { name: 'Add a sub-step to Ship' }));
    await userEvent.keyboard('Tag{Enter}Publish{Enter}');
    expect(actions.onAdd.mock.calls.map((call: readonly unknown[]) => call.slice(0, 2))).toEqual([
      [20, 'Tag'],
      [20, 'Publish'],
    ]);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'New sub-step of Ship' })).toBeNull();
  });

  it('keep the typed text when adding fails', async () => {
    const { actions } = renderSteps();
    actions.onAdd.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await userEvent.click(screen.getByRole('button', { name: 'Add a sub-step to Ship' }));
    await userEvent.keyboard('Tag{Enter}');
    const field = screen.getByRole('textbox', { name: 'New sub-step of Ship' });
    expect((field as HTMLInputElement).value).toBe('Tag');
    await userEvent.keyboard('{Enter}');
    const requestIds = actions.onAdd.mock.calls.map((call: readonly unknown[]) => call[3]);
    expect(requestIds[0]).toBe(requestIds[1]);
  });

  it('are reworded in place and deleted', async () => {
    const { actions } = renderSteps();
    await userEvent.click(screen.getByRole('button', { name: 'Edit sub-step 1.2' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'sub-step 1.2' }));
    await userEvent.keyboard('Routes and undo{Enter}');
    expect(actions.onRename).toHaveBeenCalledWith(102, 'Routes and undo', []);
    await userEvent.click(screen.getByRole('button', { name: 'Delete sub-step Routes' }));
    expect(actions.onDelete).toHaveBeenCalledWith(102, expect.any(Function));
  });

  it('offer sending only while open, and all at once only from two open ones', () => {
    renderSteps([
      withSubsteps,
      step(2, 'Ship', { substeps: [{ ...substep(4, 'Tag'), stepId: 20 }] }),
    ]);
    expect(screen.queryByRole('button', { name: /^Send sub-step Schema/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Send sub-step Routes/ })).toBeDefined();
    expect(
      screen.getByRole('button', { name: /^Send open sub-steps of Build/ }).textContent,
    ).toContain('2 open');
    expect(screen.queryByRole('button', { name: /^Send open sub-steps of Ship/ })).toBeNull();
  });

  it('are not sent without a live session', async () => {
    const { actions } = renderSteps(undefined, false);
    for (const name of [/^Send sub-step Routes/, /^Send open sub-steps of Build/]) {
      const send = screen.getByRole('button', { name });
      expect(send.title).toBe('Start or open the session first');
      await userEvent.click(send);
    }
    expect(actions.onSend).not.toHaveBeenCalled();
  });

  it('are reworded and added by voice', async () => {
    offerSpeechRecognition();
    const { actions } = renderSteps();
    await userEvent.click(screen.getByRole('button', { name: 'Edit sub-step 1.2' }));
    const editor = screen.getByRole('textbox', { name: 'sub-step 1.2' }).closest('form');
    if (editor === null) throw new Error('no editor');
    await userEvent.click(within(editor).getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'and undo', isFinal: true }]);
    });
    await userEvent.keyboard('{Enter}');
    expect(actions.onRename).toHaveBeenCalledWith(102, 'Routes and undo', []);
    await userEvent.click(screen.getByRole('button', { name: 'Add a sub-step to Ship' }));
    const field = screen.getByRole('textbox', { name: 'New sub-step of Ship' }).closest('form');
    if (field === null) throw new Error('no field');
    expect(within(field).getByRole('button', { name: 'Dictate' })).toBeDefined();
    vi.unstubAllGlobals();
  });

  it('move by keys and by dragging without moving their step', () => {
    const { actions, onMove } = renderSteps();
    const rows = substepRows();
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => new DOMRect(0, index * 30, 300, 30);
      row.setPointerCapture = vi.fn();
    });
    const [first, second, third] = rows;
    if (first === undefined || second === undefined || third === undefined) throw new Error('rows');
    fireEvent.keyDown(second, { key: 'ArrowUp', altKey: true, shiftKey: true });
    expect(actions.onMove).toHaveBeenLastCalledWith(102, { before: 101 });
    fireEvent.pointerDown(third, { button: 0, pointerId: 1, clientX: 20, clientY: 75 });
    fireEvent.pointerMove(third, { pointerId: 1, clientX: 20, clientY: 5 });
    fireEvent.pointerUp(third, { pointerId: 1, clientX: 20, clientY: 5 });
    expect(actions.onMove).toHaveBeenLastCalledWith(103, { before: 101 });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('show their delete buttons on a touch screen only once their step is tapped', async () => {
    emulateTouchScreen(true);
    renderSteps();
    expect(screen.queryByRole('button', { name: 'Delete sub-step Routes' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit sub-step 1.2' }));
    expect(screen.getByRole('button', { name: 'Delete sub-step Routes' })).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'sub-step 1.2' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit sub-step 1.2' }));
    expect(screen.getByRole('textbox', { name: 'sub-step 1.2' })).toBeDefined();
  });
});
