import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PlanItem } from '@tracker/core/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanChecklist } from '../src/components/PlanChecklist.tsx';
import { clockTime, dateTime } from '../src/time.ts';
import { latestRecognition, offerSpeechRecognition } from './fake-recognition.ts';
import { emulateScreenWidth, emulateTouchScreen } from './screen-width.ts';
import { sessionSummaryOf } from './session-summaries.ts';
import { noSubstepActions } from './substep-actions.ts';

function item(position: number, text: string, overrides: Partial<PlanItem> = {}): PlanItem {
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

const items = [
  item(1, 'Reproduce', {
    done: true,
    doneAt: '2026-11-27T12:21:00.000Z',
    doneBy: 'd0dc0497-3a45-4f31-894c-3240e2de2244',
  }),
  item(2, 'Patch'),
  item(3, 'Test'),
];

const noHandlers = {
  sendable: false,
  onSetStatus: vi.fn(),
  onSend: vi.fn(),
  onAsk: vi.fn(() => Promise.resolve()),
  onAskSteps: vi.fn(() => Promise.resolve()),
  onToggle: vi.fn(),
  onAdd: vi.fn(() => Promise.resolve()),
  onRename: vi.fn(),
  onMove: vi.fn(),
  onDelete: vi.fn(),
  onToggleSteps: vi.fn(),
  onSetStepStatuses: vi.fn(),
  substepActions: noSubstepActions(),
  onDeleteSteps: vi.fn(),
};

function renderChecklist() {
  const handlers = {
    sendable: false,
    onSetStatus: vi.fn(),
    onSend: vi.fn(),
    onAsk: vi.fn(() => Promise.resolve()),
    onAskSteps: vi.fn(() => Promise.resolve()),
    onToggle: vi.fn(),
    onAdd: vi.fn(() => Promise.resolve()),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
    onToggleSteps: vi.fn(),
    onSetStepStatuses: vi.fn(),
    substepActions: noSubstepActions(),
    onDeleteSteps: vi.fn(),
  };
  render(<PlanChecklist items={items} {...handlers} />);
  return handlers;
}

function renderSendable(sendable: boolean, shown: readonly PlanItem[] = items) {
  const onSend = vi.fn();
  render(<PlanChecklist items={shown} {...noHandlers} sendable={sendable} onSend={onSend} />);
  return onSend;
}

async function openStepMenu(stepText: string): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole('button', { name: `More actions for step ${stepText}` }));
  return screen.getByRole('menu', { name: `Actions for ${stepText}` });
}

async function chooseStepAction(stepText: string, action: string): Promise<void> {
  const menu = await openStepMenu(stepText);
  await userEvent.click(within(menu).getByRole('menuitem', { name: action }));
}

function returnFocusOf(onDelete: ReturnType<typeof vi.fn>, call: number): () => void {
  const returnFocus: unknown = onDelete.mock.calls[call]?.[1];
  if (typeof returnFocus !== 'function') throw new Error('onDelete got no focus return');
  return returnFocus as () => void;
}

describe('PlanChecklist', () => {
  it('puts the new step field above the steps', () => {
    render(<PlanChecklist items={items} {...noHandlers} />);
    const field = screen.getByRole('textbox', { name: 'New step' });
    const firstStep = screen.getAllByRole('listitem')[0];
    if (firstStep === undefined) throw new Error('no steps rendered');
    expect(
      field.compareDocumentPosition(firstStep) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('checks a step', async () => {
    const { onToggle } = renderChecklist();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Patch' }));
    expect(onToggle).toHaveBeenCalledWith(20, true);
  });

  it('opens the answers given during a step from its question count', async () => {
    const asked = {
      id: 1,
      sessionId: 's1',
      askedBy: 'session' as const,
      itemId: 10,
      askedAt: '2026-12-15T09:00:00.000Z',
      exchanges: [
        { question: 'Which database?', answer: 'SQLite' },
        { question: 'Which platforms?', answer: 'Linux' },
      ],
    };
    render(<PlanChecklist items={items} {...noHandlers} pastQuestions={[asked]} />);
    expect(screen.queryByText('SQLite')).toBeNull();
    const count = screen.getByRole('button', {
      name: '2 questions, step Reproduce',
    });
    await userEvent.click(count);
    expect(screen.getByText('SQLite')).toBeDefined();
    await userEvent.click(count);
    expect(screen.queryByText('SQLite')).toBeNull();
  });

  it('unchecks a done step', async () => {
    const { onToggle } = renderChecklist();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Reproduce' }));
    expect(onToggle).toHaveBeenCalledWith(10, false);
  });

  it('says who checked a step in the tooltip of its row only', () => {
    renderChecklist();
    const [done, open] = screen.getAllByRole('listitem');
    expect(done?.title).toMatch(/^Session d0dc0497, \d{2}:\d{2}$/);
    expect(open?.title).toBe('');
    expect(screen.queryByText(/Session d0dc0497/)).toBeNull();
  });

  it('marks a step the session reworded and says when in the tooltip and the name of the mark', () => {
    const editedAt = new Date().toISOString();
    render(
      <PlanChecklist
        items={[
          item(1, 'Patch the cookie path', {
            editedAt,
            editedBy: 'd0dc0497-3a45-4f31-894c-3240e2de2244',
            attachments: [],
          }),
          item(2, 'Ship it', { editedAt, editedBy: 'user' }),
          item(3, 'Test'),
        ]}
        {...noHandlers}
      />,
    );
    const [reworded, byUser, untouched] = screen.getAllByRole('listitem');
    const mark = reworded?.querySelector('.step-edited');
    expect(mark?.textContent).toBe('edited');
    expect(mark?.getAttribute('title')).toBe(`Reworded by the session at ${clockTime(editedAt)}`);
    expect(mark?.getAttribute('aria-label')).toBe(
      `Reworded by the session at ${clockTime(editedAt)}`,
    );
    expect(mark?.getAttribute('role')).toBe('img');
    expect(mark?.previousElementSibling?.textContent).toContain('Patch the cookie path');
    expect(byUser?.querySelector('.step-edited')).toBeNull();
    expect(untouched?.querySelector('.step-edited')).toBeNull();
  });

  it('gives the date of a rewording made on another day', () => {
    const editedAt = '2026-11-27T12:21:00.000Z';
    render(
      <PlanChecklist
        items={[item(1, 'Patch', { editedAt, editedBy: 'd0dc0497-3a45-4f31-894c-3240e2de2244' })]}
        {...noHandlers}
      />,
    );
    const mark = screen.getByRole('img', { name: /^Reworded by the session on / });
    expect(mark.getAttribute('title')).toBe(`Reworded by the session on ${dateTime(editedAt)}`);
  });

  it('adds a trimmed step and ignores a blank one', async () => {
    const { onAdd } = renderChecklist();
    const field = screen.getByRole('textbox', { name: 'New step' });
    await userEvent.type(field, '   {Enter}');
    await userEvent.type(field, '  Ship  {Enter}');
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith('Ship', [], expect.any(String));
  });

  it('clears the new step field once the step was added', async () => {
    renderChecklist();
    const field = screen.getByRole('textbox', { name: 'New step' });
    await userEvent.type(field, 'Ship{Enter}');
    await waitFor(() => {
      expect((field as HTMLInputElement).value).toBe('');
    });
  });

  it('keeps the typed step when adding it fails', async () => {
    const onAdd = vi.fn(() => Promise.reject(new Error('offline')));
    render(<PlanChecklist items={items} {...noHandlers} onAdd={onAdd} />);
    const field = screen.getByRole('textbox', { name: 'New step' });
    await userEvent.type(field, 'Ship{Enter}');
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith('Ship', [], expect.any(String));
    });
    expect((field as HTMLInputElement).value).toBe('Ship');
  });

  it('shows the Add step button only while the new step has text', async () => {
    const { onAdd } = renderChecklist();
    const field = screen.getByRole('textbox', { name: 'New step' });
    expect(screen.queryByRole('button', { name: 'Add step' })).toBeNull();
    await userEvent.type(field, '   ');
    expect(screen.queryByRole('button', { name: 'Add step' })).toBeNull();
    await userEvent.type(field, 'Ship');
    await userEvent.click(screen.getByRole('button', { name: 'Add step' }));
    expect(onAdd).toHaveBeenCalledWith('Ship', [], expect.any(String));
  });

  it('draws the Add step button as an icon at the end of the field', async () => {
    renderChecklist();
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Ship');
    const add = screen.getByRole('button', { name: 'Add step' });
    expect(add.textContent).toBe('');
    expect(add.querySelector('svg')).not.toBeNull();
    expect(add.closest('.compose-input')).not.toBeNull();
  });

  it('keeps the step actions in a column of their own after the text on a wide screen', () => {
    renderChecklist();
    const row = screen.getByText('Patch').closest('li');
    const tools = row?.querySelector('.step-tools');
    expect(tools?.parentElement).toBe(row);
    expect(tools?.previousElementSibling?.classList.contains('step-body')).toBe(true);
  });

  it('shows the number tabline card show gives each step right before its text', () => {
    render(
      <PlanChecklist items={[item(4, 'Patch'), item(7, 'Test', { done: true })]} {...noHandlers} />,
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.step-number')?.textContent)).toEqual(['4', '7']);
    expect(rows[0]?.querySelector('.step-number')?.nextElementSibling?.className).toBe('step-body');
  });

  it('keeps a line break typed into a new step as a space', async () => {
    const { onAdd } = renderChecklist();
    await userEvent.type(
      screen.getByRole('textbox', { name: 'New step' }),
      'Ship{Shift>}{Enter}{/Shift}to staging{Enter}',
    );
    expect(onAdd).toHaveBeenCalledWith('Ship to staging', [], expect.any(String));
  });

  it('deletes a step from its actions menu and closes the menu', async () => {
    const { onDelete } = renderChecklist();
    await chooseStepAction('Patch', 'Delete step Patch');
    expect(onDelete).toHaveBeenCalledWith(20, expect.any(Function));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps only the send, add a sub-step and more actions buttons on an open step', () => {
    render(<PlanChecklist items={items} {...noHandlers} />);
    const tools = screen
      .getByText('Patch')
      .closest('li')
      ?.querySelector<HTMLElement>('.step-tools');
    if (tools === null || tools === undefined) throw new Error('no step tools');
    expect(
      within(tools)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual([
      'Send step Patch to the session',
      'Add a sub-step to Patch',
      'More actions for step Patch',
    ]);
  });

  it('lists ask, pause, move to and delete in the actions menu, each with a caption', async () => {
    render(
      <PlanChecklist
        items={items}
        {...noHandlers}
        otherLists={[
          { id: 2, cardId: 1, name: 'Bugs', position: 2, working: false },
          { id: 3, cardId: 1, name: 'Ideas', position: 3, working: false },
        ]}
        onMoveToList={vi.fn()}
      />,
    );
    const menu = await openStepMenu('Patch');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((entry) => [entry.getAttribute('aria-label') ?? entry.textContent, entry.textContent]),
    ).toEqual([
      ['Ask about step Patch', 'Ask'],
      ['Pause step Patch', 'Pause'],
      ['Move to', 'Move to'],
      ['Delete step Patch', 'Delete'],
    ]);
    expect(within(menu).getByRole('separator')).toBeDefined();
    expect(document.activeElement).toBe(
      within(menu).getByRole('menuitem', { name: 'Ask about step Patch' }),
    );
  });

  it('closes the actions menu with Escape and returns focus to its button', async () => {
    renderChecklist();
    await openStepMenu('Patch');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Pause step Patch' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'More actions for step Patch' }),
    );
  });

  it('closes the actions menu on a press outside it', async () => {
    renderChecklist();
    await openStepMenu('Patch');
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it("hands over a way to focus the next step's actions button after deleting a step", async () => {
    const { onDelete } = renderChecklist();
    await chooseStepAction('Patch', 'Delete step Patch');
    returnFocusOf(onDelete, 0)();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'More actions for step Test' }),
    );
  });

  it('hands over a way to focus the new step field after deleting the last step', async () => {
    const { onDelete } = renderChecklist();
    await chooseStepAction('Test', 'Delete step Test');
    returnFocusOf(onDelete, 0)();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'New step' }));
  });

  it('sends one open step to the session', async () => {
    const onSend = renderSendable(true);
    await userEvent.click(screen.getByRole('button', { name: 'Send step Patch to the session' }));
    expect(onSend).toHaveBeenCalledWith([20]);
  });

  it('offers no send button on a done step', () => {
    renderSendable(true);
    expect(screen.queryByRole('button', { name: 'Send step Reproduce to the session' })).toBeNull();
  });

  it('says why a step cannot be sent while no session is live, and sends nothing', async () => {
    const onSend = renderSendable(false);
    const send = screen.getByRole('button', { name: 'Send step Patch to the session' });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe('Start or open the session first');
    await userEvent.click(send);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('shows a spinner on the step the agent is working on and keeps it checkable', async () => {
    const onSend = vi.fn();
    const onToggle = vi.fn();
    const started = [item(1, 'Patch', { startedAt: '2026-12-03T10:00:00.000Z' }), item(2, 'Ship')];
    render(
      <PlanChecklist
        items={started}
        {...noHandlers}
        onToggle={onToggle}
        onSend={onSend}
        sendable
      />,
    );
    const [patchRow, shipRow] = screen.getAllByRole('listitem');
    expect(patchRow?.querySelector('.indicator-spinner')).not.toBeNull();
    expect(shipRow?.querySelector('.indicator-spinner')).toBeNull();
    expect(screen.getByText('Working on this step')).toBeDefined();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Patch' }));
    expect(onToggle).toHaveBeenCalledWith(10, true);
  });

  describe('the tooltip of the step in work', () => {
    afterEach(() => {
      emulateTouchScreen(false);
    });

    const startedAt = new Date(Date.now() - 12 * 60_000).toISOString();
    const inWork = [
      item(1, 'Patch', { startedAt }),
      item(2, 'Ship'),
      item(3, 'Announce', { done: true }),
    ];
    const progress = {
      session: { ...sessionSummaryOf('s1', { state: 'working' }).session },
      working: { name: 'Main', steps: inWork },
    };

    function renderInWork(onToggle = vi.fn()) {
      render(
        <PlanChecklist
          items={inWork}
          {...noHandlers}
          onToggle={onToggle}
          session={{ state: 'working', openQuestion: false }}
          progress={progress}
        />,
      );
      return onToggle;
    }

    const markOf = () => {
      const mark = screen.getByRole('checkbox', { name: 'Done: Patch' }).closest('label');
      if (mark === null) throw new Error('no step mark');
      return mark;
    };

    it('shows what the board knows about the step on hover and hides it on leave', async () => {
      renderInWork();
      expect(screen.queryByRole('tooltip')).toBeNull();
      await userEvent.hover(markOf());
      const tooltip = screen.getByRole('tooltip');
      expect(tooltip.textContent).toContain('In work12 min');
      expect(tooltip.textContent).toContain('Sessionworking');
      expect(tooltip.textContent).toContain('Left0 queued, 1 open in Main');
      await userEvent.unhover(markOf());
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('shows on keyboard focus, describes the checkbox and hides on Escape', async () => {
      renderInWork();
      screen.getByRole('checkbox', { name: 'Done: Patch' }).focus();
      const tooltip = await screen.findByRole('tooltip');
      expect(
        screen.getByRole('checkbox', { name: 'Done: Patch' }).getAttribute('aria-describedby'),
      ).toBe(tooltip.id);
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('keeps the tooltip open while the pointer moves from the mark onto it', async () => {
      renderInWork();
      await userEvent.hover(markOf());
      const tooltip = screen.getByRole('tooltip');
      await userEvent.hover(tooltip);
      expect(screen.getByRole('tooltip')).toBe(tooltip);
      await userEvent.unhover(tooltip);
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('hides the hovered tooltip on Escape without moving the pointer or the focus', async () => {
      renderInWork();
      await userEvent.hover(markOf());
      expect(screen.getByRole('tooltip')).toBeDefined();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('describes the checkbox before the tooltip opens, so a screen reader reads it on the first focus', () => {
      renderInWork();
      const describedBy = screen
        .getByRole('checkbox', { name: 'Done: Patch' })
        .getAttribute('aria-describedby');
      expect(describedBy).not.toBeNull();
      const description = document.getElementById(describedBy ?? '');
      expect(description?.textContent).toContain('In work12 min');
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('shows no tooltip on a step that is not in work', async () => {
      renderInWork();
      const ship = screen.getByRole('checkbox', { name: 'Done: Ship' }).closest('label');
      if (ship === null) throw new Error('no step mark');
      await userEvent.hover(ship);
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('opens on the first tap on a phone and marks the step done only on the next one', async () => {
      emulateTouchScreen(true);
      const onToggle = renderInWork();
      const spinner = markOf().querySelector('.indicator-spinner');
      if (spinner === null) throw new Error('no spinner');
      await userEvent.click(spinner);
      expect(screen.getByRole('tooltip').textContent).toContain('Tap again to mark it done');
      expect(onToggle).not.toHaveBeenCalled();
      await userEvent.click(spinner);
      expect(onToggle).toHaveBeenCalledWith(10, true);
    });
  });

  it('shows the pause icon instead of the spinner on a started step while the session is paused', () => {
    const started = [item(1, 'Patch', { startedAt: '2026-12-03T10:00:00.000Z' })];
    render(
      <PlanChecklist
        items={started}
        {...noHandlers}
        session={{ state: 'paused', openQuestion: false }}
      />,
    );
    expect(document.querySelector('.indicator-spinner')).toBeNull();
    expect(document.querySelector('.indicator-paused')).not.toBeNull();
    expect(screen.getByText('Paused on this step')).toBeDefined();
  });

  it('shows no spinner on a started step once it is done', () => {
    const finished = [item(1, 'Patch', { startedAt: '2026-12-03T10:00:00.000Z', done: true })];
    render(<PlanChecklist items={finished} {...noHandlers} sendable onSend={vi.fn()} />);
    expect(document.querySelector('.indicator-spinner')).toBeNull();
  });

  it('keeps the Send button of the step in progress enabled', async () => {
    const onSend = vi.fn();
    const started = [item(1, 'Patch', { startedAt: '2026-12-03T10:00:00.000Z' })];
    render(<PlanChecklist items={started} {...noHandlers} sendable onSend={onSend} />);
    const send = screen.getByRole('button', { name: 'Send step Patch to the session' });
    expect(send.getAttribute('aria-disabled')).toBe('false');
    await userEvent.click(send);
    expect(onSend).toHaveBeenCalledWith([10]);
  });

  describe('asking about a step', () => {
    const renderAsking = (sendable: boolean, onAsk = vi.fn(() => Promise.resolve())) => {
      render(<PlanChecklist items={items} {...noHandlers} sendable={sendable} onAsk={onAsk} />);
      return onAsk;
    };
    const askButton = () => screen.getByRole('button', { name: 'Ask about step Reproduce' });
    const askItem = async (stepText = 'Patch') =>
      within(await openStepMenu(stepText)).getByRole('menuitem', {
        name: `Ask about step ${stepText}`,
      });
    const questionField = () => screen.getByRole('textbox', { name: 'Question about step Patch' });

    it('offers a question on done steps as well as open ones, but no send button on done ones', async () => {
      renderAsking(true);
      expect(await askItem()).toBeDefined();
      await userEvent.keyboard('{Escape}');
      expect(askButton()).toBeDefined();
      expect(
        screen.queryByRole('button', { name: 'Send step Reproduce to the session' }),
      ).toBeNull();
    });

    it('opens the question field on a done step and sends the question about it', async () => {
      const onAsk = renderAsking(true);
      await userEvent.click(askButton());
      const field = screen.getByRole('textbox', { name: 'Question about step Reproduce' });
      expect(document.activeElement).toBe(field);
      await userEvent.type(field, 'How did you check it?{Enter}');
      expect(onAsk).toHaveBeenCalledWith(10, 'How did you check it?');
    });

    it('opens a one-line question field under the step and sends the question on Enter', async () => {
      const onAsk = renderAsking(true);
      await userEvent.click(await askItem());
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(questionField());
      await userEvent.type(questionField(), '  Which file?  {Enter}');
      expect(onAsk).toHaveBeenCalledWith(20, 'Which file?');
      await waitFor(() => {
        expect(screen.queryByRole('textbox', { name: 'Question about step Patch' })).toBeNull();
      });
    });

    it('shows the question under the step as soon as the board has it, without a click on the count', async () => {
      const view = render(<PlanChecklist items={items} {...noHandlers} sendable />);
      await userEvent.click(await askItem());
      await userEvent.type(questionField(), 'Which file?{Enter}');
      const mine = {
        id: 1,
        sessionId: 's1',
        askedBy: 'user' as const,
        itemId: 20,
        askedAt: '2026-12-15T09:00:00.000Z',
        exchanges: [{ question: 'Which file?', answer: null }],
      };
      view.rerender(
        <PlanChecklist items={items} {...noHandlers} sendable pastQuestions={[mine]} />,
      );
      expect(screen.getByText("Waiting for the session's answer")).toBeDefined();
    });

    it('keeps the question when asking fails', async () => {
      renderAsking(
        true,
        vi.fn(() => Promise.reject(new Error('offline'))),
      );
      await userEvent.click(await askItem());
      await userEvent.type(questionField(), 'Which file?{Enter}');
      expect((questionField() as HTMLInputElement).value).toBe('Which file?');
    });

    it('shows the Ask send button as an icon only while the question has text', async () => {
      const onAsk = renderAsking(true);
      await userEvent.click(await askItem());
      expect(screen.queryByRole('button', { name: 'Ask' })).toBeNull();
      await userEvent.type(questionField(), '   ');
      expect(screen.queryByRole('button', { name: 'Ask' })).toBeNull();
      await userEvent.type(questionField(), 'Which file?');
      const send = screen.getByRole('button', { name: 'Ask' });
      expect(send.textContent).toBe('');
      expect(send.querySelector('svg')).not.toBeNull();
      await userEvent.click(send);
      expect(onAsk).toHaveBeenCalledWith(20, 'Which file?');
    });

    it('closes the question field with Escape without asking', async () => {
      const onAsk = renderAsking(true);
      await userEvent.click(await askItem());
      await userEvent.type(questionField(), 'Which{Escape}');
      expect(screen.queryByRole('textbox', { name: 'Question about step Patch' })).toBeNull();
      expect(onAsk).not.toHaveBeenCalled();
    });

    it('says why nothing can be asked while no session is live', async () => {
      renderAsking(false);
      const ask = await askItem();
      expect(ask.getAttribute('aria-disabled')).toBe('true');
      expect(ask.title).toBe('Start or open the session first');
      await userEvent.click(ask);
      expect(screen.queryByRole('textbox', { name: 'Question about step Patch' })).toBeNull();
    });
  });

  describe('step markers', () => {
    const mixed = [
      item(1, 'Reproduce', { done: true }),
      item(2, 'Patch', { startedAt: '2026-12-03T10:00:00.000Z' }),
      item(3, 'Test', { pausedAt: '2026-12-03T10:05:00.000Z' }),
      item(4, 'Ship'),
    ];
    const rowOf = (text: string): HTMLElement => {
      const row = screen.getByText(text).closest('li');
      if (row === null) throw new Error(`no step ${text}`);
      return row;
    };
    const markOf = (text: string) => rowOf(text).querySelector('.step-mark');

    it('shows no status chip on any step', () => {
      render(<PlanChecklist items={mixed} {...noHandlers} />);
      expect(screen.queryByRole('button', { name: /^Status of / })).toBeNull();
      expect(screen.queryByText('Waiting')).toBeNull();
      expect(screen.queryByText('In progress')).toBeNull();
      expect(screen.queryByText('Done')).toBeNull();
    });

    it('keeps the in-progress spinner on the started step and no marker beside it', () => {
      render(<PlanChecklist items={mixed} {...noHandlers} />);
      expect(rowOf('Patch').querySelector('.step-check .indicator-spinner')).not.toBeNull();
      expect(markOf('Patch')?.textContent).toBe('');
    });

    it('numbers the queued steps and explains the queue in the tooltip', () => {
      const queueMarks = new Map([
        [20, { kind: 'queued', place: 2 } as const],
        [40, { kind: 'queued', place: 1 } as const],
      ]);
      render(
        <PlanChecklist
          items={[item(2, 'Patch'), item(4, 'Ship')]}
          {...noHandlers}
          queueMarks={queueMarks}
        />,
      );
      expect(markOf('Patch')?.textContent).toBe('2');
      expect(markOf('Ship')?.textContent).toBe('1');
      expect(markOf('Ship')?.querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(
        'Queued, number 1',
      );
      expect(markOf('Ship')?.querySelector('[title]')?.getAttribute('title')).toBe(
        'Sent to the session, waiting for its turn',
      );
    });

    it('marks a step auto-send holds back as up next, apart from the queue', () => {
      const queueMarks = new Map([[40, { kind: 'up-next' } as const]]);
      render(<PlanChecklist items={[item(4, 'Ship')]} {...noHandlers} queueMarks={queueMarks} />);
      const mark = markOf('Ship')?.querySelector('[title]');
      expect(mark?.textContent).toBe('');
      expect(mark?.getAttribute('aria-label')).toBe('Up next');
      expect(mark?.getAttribute('data-queue')).toBe('up-next');
      expect(mark?.getAttribute('title')).toBe(
        'Auto-send will hand this to the session when it is free',
      );
    });

    it('says a step the session finished without taking was not taken', () => {
      const queueMarks = new Map([[40, { kind: 'not-taken' } as const]]);
      render(<PlanChecklist items={[item(4, 'Ship')]} {...noHandlers} queueMarks={queueMarks} />);
      expect(markOf('Ship')?.textContent).toBe('');
      expect(markOf('Ship')?.querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(
        'Sent, not taken, clear the mark',
      );
      expect(markOf('Ship')?.querySelector('[title]')?.getAttribute('title')).toMatch(
        /Click to clear the mark/,
      );
    });

    it('sets a step the session did not take back to waiting when its mark is clicked', async () => {
      const onSetStatus = vi.fn();
      const queueMarks = new Map([[40, { kind: 'not-taken' } as const]]);
      render(
        <PlanChecklist
          items={[item(4, 'Ship')]}
          {...noHandlers}
          onSetStatus={onSetStatus}
          queueMarks={queueMarks}
        />,
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'Sent, not taken, clear the mark' }),
      );
      expect(onSetStatus).toHaveBeenCalledWith(40, 'waiting');
    });

    it('marks a step paused by hand', () => {
      render(<PlanChecklist items={mixed} {...noHandlers} />);
      expect(markOf('Test')?.textContent).toBe('');
      expect(markOf('Test')?.querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(
        'Paused',
      );
    });

    it('pauses an open step from its actions', async () => {
      const onSetStatus = vi.fn();
      render(<PlanChecklist items={mixed} {...noHandlers} onSetStatus={onSetStatus} />);
      await chooseStepAction('Ship', 'Pause step Ship');
      expect(onSetStatus).toHaveBeenCalledWith(40, 'paused');
    });

    it('resumes a paused step into waiting, and a started one into progress', async () => {
      const onSetStatus = vi.fn();
      const pausedStarted = item(5, 'Deploy', {
        startedAt: '2026-12-03T10:00:00.000Z',
        pausedAt: '2026-12-03T10:05:00.000Z',
      });
      render(
        <PlanChecklist
          items={[...mixed, pausedStarted]}
          {...noHandlers}
          onSetStatus={onSetStatus}
        />,
      );
      await chooseStepAction('Test', 'Resume step Test');
      expect(onSetStatus).toHaveBeenCalledWith(30, 'waiting');
      await chooseStepAction('Deploy', 'Resume step Deploy');
      expect(onSetStatus).toHaveBeenCalledWith(50, 'in-progress');
    });

    it('shows the actions of a done step in its row, without a menu or a pause', async () => {
      const onMoveToList = vi.fn();
      const onDelete = vi.fn();
      render(
        <PlanChecklist
          items={mixed}
          {...noHandlers}
          otherLists={[{ id: 2, cardId: 1, name: 'Bugs', position: 2, working: false }]}
          onMoveToList={onMoveToList}
          onDelete={onDelete}
        />,
      );
      expect(screen.queryByRole('button', { name: 'More actions for step Reproduce' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^(Pause|Resume) step Reproduce/ })).toBeNull();
      expect(screen.getByRole('button', { name: 'Ask about step Reproduce' })).toBeDefined();
      await userEvent.click(
        screen.getByRole('button', { name: 'Move step Reproduce to another list' }),
      );
      await userEvent.click(screen.getByRole('menuitem', { name: 'Bugs' }));
      expect(onMoveToList).toHaveBeenCalledWith(10, 2);
      await userEvent.click(screen.getByRole('button', { name: 'Delete step Reproduce' }));
      expect(onDelete).toHaveBeenCalledWith(10, expect.any(Function));
    });
  });

  describe('completion time', () => {
    const hour = 3_600_000;
    const doneAgo = (milliseconds: number) =>
      item(1, 'Reproduce', {
        done: true,
        doneAt: new Date(Date.now() - milliseconds).toISOString(),
        doneBy: 'user',
      });
    const timeOf = () => screen.getByText('Reproduce').closest('li')?.querySelector('time');

    it('shows how long ago a step was done, with the exact time in the tooltip', () => {
      const step = doneAgo(2 * hour + 60_000);
      render(<PlanChecklist items={[step]} {...noHandlers} />);
      expect(timeOf()?.textContent).toBe('2 h ago');
      expect(timeOf()?.getAttribute('title')).toBe(`Done ${dateTime(step.doneAt ?? '')}`);
      expect(timeOf()?.getAttribute('datetime')).toBe(step.doneAt);
    });

    it('shows the date of a step done more than a day ago', () => {
      const step = doneAgo(3 * 24 * hour);
      render(<PlanChecklist items={[step]} {...noHandlers} />);
      expect(timeOf()?.textContent).toBe(dateTime(step.doneAt ?? '').split(',')[0]);
    });

    it('shows no time on a step done before completion times were kept', () => {
      render(<PlanChecklist items={[item(1, 'Reproduce', { done: true })]} {...noHandlers} />);
      expect(timeOf()).toBeNull();
    });

    it('shows no time on an open step', () => {
      render(<PlanChecklist items={[item(1, 'Reproduce')]} {...noHandlers} />);
      expect(timeOf()).toBeNull();
    });
  });

  describe('ordered by state', () => {
    const mixed = [
      item(1, 'Reproduce', { done: true }),
      item(2, 'Patch'),
      item(3, 'Test', { startedAt: '2026-12-03T10:00:00.000Z' }),
    ];
    const shownTexts = () =>
      screen.getAllByRole('listitem').map((row) => row.querySelector('.editable')?.textContent);

    it('shows the step in progress first and done steps last', () => {
      render(<PlanChecklist items={mixed} {...noHandlers} order="state" />);
      expect(shownTexts()).toEqual(['Test', 'Patch', 'Reproduce']);
    });

    it('keeps the stored order as added', () => {
      render(<PlanChecklist items={mixed} {...noHandlers} order="added" />);
      expect(shownTexts()).toEqual(['Reproduce', 'Patch', 'Test']);
    });

    describe('reordering within a state', () => {
      const queue = [
        item(1, 'Reproduce', { done: true }),
        item(2, 'Patch'),
        item(3, 'Test', { startedAt: '2026-12-03T10:00:00.000Z' }),
        item(4, 'Ship'),
      ];
      const renderQueue = () => {
        const onMove = vi.fn();
        render(<PlanChecklist items={queue} {...noHandlers} order="state" onMove={onMove} />);
        const rows = screen.getAllByRole('listitem');
        rows.forEach((row, index) => {
          row.getBoundingClientRect = () => new DOMRect(0, index * 40, 300, 40);
        });
        return { onMove, rows };
      };
      const rowAt = (rows: readonly HTMLElement[], index: number) => {
        const row = rows[index];
        if (row === undefined) throw new Error(`no row ${String(index)}`);
        return row;
      };
      const dragRow = (row: HTMLElement, fromY: number, toY: number) => {
        fireEvent.pointerDown(row, { button: 0, pointerId: 1, clientX: 20, clientY: fromY });
        fireEvent.pointerMove(row, { pointerId: 1, clientX: 20, clientY: toY });
        fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: toY });
      };

      it('shows the grip on every step', () => {
        renderQueue();
        expect(document.querySelectorAll('.step-grip')).toHaveLength(4);
      });

      it('moves an open step dragged above another open step to go before it', () => {
        const { onMove, rows } = renderQueue();
        dragRow(rowAt(rows, 2), 100, 45);
        expect(onMove).toHaveBeenCalledWith(40, { before: 20 });
      });

      it('keeps a step dragged past the done steps last among the open ones', () => {
        const { onMove, rows } = renderQueue();
        dragRow(rowAt(rows, 1), 60, 155);
        expect(onMove).toHaveBeenCalledWith(20, { after: 40 });
      });

      it('moves nothing when an open step is dragged above the step in progress', () => {
        const { onMove, rows } = renderQueue();
        dragRow(rowAt(rows, 1), 60, 5);
        expect(onMove).not.toHaveBeenCalled();
      });

      it('moves a step by keys only among the steps in the same state', () => {
        const { onMove, rows } = renderQueue();
        fireEvent.keyDown(rowAt(rows, 2), { key: 'ArrowDown', altKey: true, shiftKey: true });
        expect(onMove).not.toHaveBeenCalled();
        fireEvent.keyDown(rowAt(rows, 2), { key: 'ArrowUp', altKey: true, shiftKey: true });
        expect(onMove).toHaveBeenCalledWith(40, { before: 20 });
      });
    });
  });

  it('renames a step', async () => {
    const { onRename } = renderChecklist();
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 3' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'step 3' }), ' on Safari{Enter}');
    expect(onRename).toHaveBeenCalledWith(30, 'Test on Safari', []);
  });

  it('renames a step in a field that wraps, keeping a line break as a space', async () => {
    const { onRename } = renderChecklist();
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 3' }));
    const field = screen.getByRole('textbox', { name: 'step 3' });
    expect(field.tagName).toBe('TEXTAREA');
    await userEvent.type(field, '{Shift>}{Enter}{/Shift}on Safari{Enter}');
    expect(onRename).toHaveBeenCalledWith(30, 'Test on Safari', []);
  });

  describe('reordering', () => {
    const rowOf = (name: string) => {
      const row = screen.getByRole('button', { name: `Edit step ${name}` }).closest('li');
      if (row === null) throw new Error(`no step ${name}`);
      return row;
    };
    const placeRows = () => {
      screen.getAllByRole('listitem').forEach((row, index) => {
        row.getBoundingClientRect = () => new DOMRect(0, index * 40, 300, 40);
      });
    };
    const startDrag = (position: string, fromY: number, toY: number) => {
      placeRows();
      const row = rowOf(position);
      fireEvent.pointerDown(row, { button: 0, pointerId: 1, clientX: 20, clientY: fromY });
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 20, clientY: toY });
      return row;
    };

    it('renders no move buttons', () => {
      renderChecklist();
      expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    });

    it('moves a step dragged below a later one to go after it', () => {
      const { onMove } = renderChecklist();
      const row = startDrag('1', 20, 110);
      expect(row.classList.contains('dragging')).toBe(true);
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 110 });
      expect(onMove).toHaveBeenCalledWith(10, { after: 30 });
    });

    it('moves a step dragged above an earlier one to go before it', () => {
      const { onMove } = renderChecklist();
      const row = startDrag('3', 100, 5);
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 5 });
      expect(onMove).toHaveBeenCalledWith(30, { before: 10 });
    });

    it('marks the gap a dragged step would land in', () => {
      renderChecklist();
      startDrag('1', 20, 110);
      expect(rowOf('3').classList.contains('step-gap-after')).toBe(true);
      expect(rowOf('2').classList.contains('step-gap-after')).toBe(false);
    });

    it('ignores a step dropped back where it was', () => {
      const { onMove } = renderChecklist();
      const row = startDrag('2', 60, 70);
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 70 });
      expect(onMove).not.toHaveBeenCalled();
    });

    it('starts a drag only once the pointer has moved 4 pixels', () => {
      const { onMove } = renderChecklist();
      const row = startDrag('1', 20, 22);
      expect(row.classList.contains('dragging')).toBe(false);
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 22 });
      expect(onMove).not.toHaveBeenCalled();
    });

    it('does not start a drag from the checkbox', () => {
      renderChecklist();
      placeRows();
      const row = rowOf('2');
      fireEvent.pointerDown(screen.getByRole('checkbox', { name: 'Done: Patch' }), {
        button: 0,
        pointerId: 1,
        clientX: 20,
        clientY: 60,
      });
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 20, clientY: 120 });
      expect(row.classList.contains('dragging')).toBe(false);
    });

    it('cancels a drag with Escape and keeps that Escape from the page', () => {
      const { onMove } = renderChecklist();
      const seen = vi.fn();
      document.addEventListener('keydown', seen);
      try {
        const row = startDrag('1', 20, 110);
        fireEvent.keyDown(document.body, { key: 'Escape' });
        expect(seen).not.toHaveBeenCalled();
        expect(row.classList.contains('dragging')).toBe(false);
        fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 100 });
        expect(onMove).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', seen);
      }
    });

    it('ends a drag when the row loses the pointer capture', () => {
      const { onMove } = renderChecklist();
      const row = startDrag('1', 20, 110);
      fireEvent.lostPointerCapture(row, { pointerId: 1 });
      expect(row.classList.contains('dragging')).toBe(false);
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 100 });
      expect(onMove).not.toHaveBeenCalled();
    });

    it('moves the focused step up with Alt+Shift+ArrowUp', async () => {
      const { onMove } = renderChecklist();
      screen.getByRole('checkbox', { name: 'Done: Patch' }).focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowUp}{/Shift}{/Alt}');
      expect(onMove).toHaveBeenCalledWith(20, { before: 10 });
    });

    it('moves the focused step down with Alt+Shift+ArrowDown', async () => {
      const { onMove } = renderChecklist();
      screen.getByRole('checkbox', { name: 'Done: Patch' }).focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}');
      expect(onMove).toHaveBeenCalledWith(20, { after: 30 });
    });

    it('does not move the first step up or the last step down', async () => {
      const { onMove } = renderChecklist();
      screen.getByRole('checkbox', { name: 'Done: Reproduce' }).focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowUp}{/Shift}{/Alt}');
      screen.getByRole('checkbox', { name: 'Done: Test' }).focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}');
      expect(onMove).not.toHaveBeenCalled();
    });

    it('leaves a plain arrow key alone', async () => {
      const { onMove } = renderChecklist();
      screen.getByRole('checkbox', { name: 'Done: Patch' }).focus();
      await userEvent.keyboard('{ArrowUp}');
      expect(onMove).not.toHaveBeenCalled();
    });

    it('announces the new position after a keyboard move', async () => {
      renderChecklist();
      screen.getByRole('checkbox', { name: 'Done: Patch' }).focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}');
      expect(screen.getByRole('status').textContent).toBe('Step moved to 3 of 3');
    });

    it('announces nothing when a step cannot move further', async () => {
      renderChecklist();
      screen.getByRole('checkbox', { name: 'Done: Reproduce' }).focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowUp}{/Shift}{/Alt}');
      expect(screen.getByRole('status').textContent).toBe('');
    });

    it('advertises the move and the select shortcuts on every step', () => {
      renderChecklist();
      for (const row of screen.getAllByRole('listitem')) {
        expect(row.getAttribute('aria-keyshortcuts')).toBe(
          'Alt+Shift+ArrowUp Alt+Shift+ArrowDown Shift+ArrowUp Shift+ArrowDown',
        );
      }
    });

    it('keeps focus on the moved step after a keyboard move reorders the list', async () => {
      const onMove = vi.fn();
      const { rerender } = render(<PlanChecklist items={items} {...noHandlers} onMove={onMove} />);
      const checkbox = screen.getByRole('checkbox', { name: 'Done: Patch' });
      checkbox.focus();
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}');
      const [first, patch, test] = items;
      if (first === undefined || patch === undefined || test === undefined)
        throw new Error('items');
      rerender(<PlanChecklist items={[first, test, patch]} {...noHandlers} onMove={onMove} />);
      expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Done: Patch' }));
    });

    it('ignores Alt+Shift+Arrow while a step is being edited', async () => {
      const { onMove } = renderChecklist();
      await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
      await userEvent.keyboard('{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}');
      expect(onMove).not.toHaveBeenCalled();
    });

    it('leaves a finger moving over the step text to scroll the list, not to drag the step', () => {
      renderChecklist();
      placeRows();
      const row = rowOf('2');
      fireEvent.pointerDown(screen.getByText('Patch'), {
        button: 0,
        pointerId: 1,
        pointerType: 'touch',
        clientX: 20,
        clientY: 60,
      });
      fireEvent.pointerMove(row, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 80 });
      expect(row.classList.contains('dragging')).toBe(false);
    });

    it('drags a step by its grip with a finger', () => {
      renderChecklist();
      placeRows();
      const row = rowOf('2');
      const grip = row.querySelector('.step-grip');
      if (grip === null) throw new Error('no grip');
      fireEvent.pointerDown(grip, {
        button: 0,
        pointerId: 1,
        pointerType: 'touch',
        clientX: 20,
        clientY: 60,
      });
      fireEvent.pointerMove(row, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 80 });
      expect(row.classList.contains('dragging')).toBe(true);
    });

    it('forgets a press released outside the row before any drag began', () => {
      const { onMove } = renderChecklist();
      placeRows();
      const row = rowOf('1');
      fireEvent.pointerDown(row, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
      fireEvent.pointerUp(document.body, { pointerId: 1, clientX: 400, clientY: 400 });
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 20, clientY: 110 });
      expect(row.classList.contains('dragging')).toBe(false);
      fireEvent.pointerUp(row, { pointerId: 1, clientX: 20, clientY: 110 });
      expect(onMove).not.toHaveBeenCalled();
    });

    it('captures the pointer only once a press moves 4 pixels', () => {
      const captured = vi.spyOn(Element.prototype, 'setPointerCapture');
      try {
        renderChecklist();
        const row = startDrag('1', 20, 22);
        expect(captured).not.toHaveBeenCalled();
        fireEvent.pointerMove(row, { pointerId: 1, clientX: 20, clientY: 90 });
        expect(captured).toHaveBeenCalledOnce();
      } finally {
        captured.mockRestore();
      }
    });

    it('still edits, sends and deletes from a step that can be dragged', async () => {
      const onSend = vi.fn();
      const onDelete = vi.fn();
      const onRename = vi.fn();
      render(
        <PlanChecklist
          items={items}
          {...noHandlers}
          sendable
          onSend={onSend}
          onDelete={onDelete}
          onRename={onRename}
        />,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Send step Patch to the session' }));
      await chooseStepAction('Patch', 'Delete step Patch');
      await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
      await userEvent.type(screen.getByRole('textbox', { name: 'step 2' }), '!{Enter}');
      expect(onSend).toHaveBeenCalledWith([20]);
      expect(onDelete).toHaveBeenCalledWith(20, expect.any(Function));
      expect(onRename).toHaveBeenCalledWith(20, 'Patch!', []);
    });

    it('does not start a drag from the send and delete buttons', () => {
      renderChecklist();
      placeRows();
      const row = rowOf('2');
      fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions for step Patch' }), {
        button: 0,
        pointerId: 1,
        clientX: 20,
        clientY: 60,
      });
      fireEvent.pointerMove(row, { pointerId: 1, clientX: 20, clientY: 120 });
      expect(row.classList.contains('dragging')).toBe(false);
    });
  });
});

describe('PlanChecklist on a touch screen', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stepRow = (text: string): HTMLElement => {
    const row = screen.getByText(text).closest('li');
    if (row === null) throw new Error(`no step ${text}`);
    return row;
  };

  it('shows the step numbers on a touch screen too', () => {
    emulateTouchScreen(true);
    render(<PlanChecklist items={items} {...noHandlers} />);
    expect(
      screen.getAllByRole('listitem').map((row) => row.querySelector('.step-number')?.textContent),
    ).toEqual(expect.arrayContaining(['1', '2', '3']));
  });

  it('keeps the step actions out of the row until it is tapped, so the text has the full width', () => {
    emulateTouchScreen(true);
    renderChecklist();
    expect(screen.queryByRole('button', { name: 'More actions for step Patch' })).toBeNull();
    expect(stepRow('Patch').querySelector('.step-grip')).toBeNull();
  });

  it('shows the send and delete buttons and the grip on the tapped step only', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(stepRow('Patch'));
    const actions = stepRow('Patch').querySelector<HTMLElement>('.step-actions');
    if (actions === null) throw new Error('no actions row');
    expect(
      within(actions).getByRole('button', { name: 'More actions for step Patch' }),
    ).toBeDefined();
    expect(
      within(actions).getByRole('button', { name: 'Send step Patch to the session' }),
    ).toBeDefined();
    expect(actions.querySelector('.step-grip')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions for step Test' })).toBeNull();
  });

  it('reveals the actions on the first tap on the text and edits it on the next', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
    expect(screen.queryByRole('textbox', { name: 'step 2' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More actions for step Patch' })).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
    expect(screen.getByRole('textbox', { name: 'step 2' })).toBeDefined();
  });

  it('puts the revealed actions in a row under the step text, as wide as the step', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(stepRow('Patch'));
    const row = stepRow('Patch');
    const actions = row.querySelector('.step-actions');
    expect(actions?.parentElement).toBe(row);
    expect(row.lastElementChild).toBe(actions);
    expect(row.querySelector('.step-body')?.textContent).toBe('Patch');
  });

  it('keeps the revealed actions under the field while a step is edited', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
    expect(screen.getByRole('textbox', { name: 'step 2' })).toBeDefined();
    expect(stepRow('Patch').lastElementChild?.className).toBe('step-actions');
  });

  it('reveals the actions when Enter opens a step from a keyboard', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    screen.getByRole('button', { name: 'Edit step 2' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'More actions for step Patch' })).toBeDefined();
  });

  it('hides the actions only when a tap elsewhere completes, so nothing moves under the finger', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(stepRow('Patch'));
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole('button', { name: 'More actions for step Patch' })).toBeDefined();
    fireEvent.click(document.body);
    expect(screen.queryByRole('button', { name: 'More actions for step Patch' })).toBeNull();
  });

  it('hides the actions again on a tap elsewhere', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(stepRow('Patch'));
    await userEvent.click(document.body);
    expect(screen.queryByRole('button', { name: 'More actions for step Patch' })).toBeNull();
  });

  it('moves the actions to another step tapped next', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    await userEvent.click(stepRow('Patch'));
    await userEvent.click(stepRow('Test'));
    expect(screen.queryByRole('button', { name: 'More actions for step Patch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More actions for step Test' })).toBeDefined();
  });

  it('keeps the actions behind a tap on a phone-width screen even without a touch screen', async () => {
    emulateTouchScreen(false);
    emulateScreenWidth(390);
    renderChecklist();
    expect(screen.queryByRole('button', { name: 'More actions for step Patch' })).toBeNull();
    await userEvent.click(stepRow('Patch'));
    expect(screen.getByRole('button', { name: 'More actions for step Patch' })).toBeDefined();
    emulateScreenWidth(1200);
  });

  it('ticks a step on a tap of its checkbox without revealing its actions', async () => {
    emulateTouchScreen(true);
    const handlers = renderChecklist();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Patch' }));
    expect(handlers.onToggle).toHaveBeenCalledWith(20, true);
    expect(screen.queryByRole('button', { name: 'More actions for step Patch' })).toBeNull();
  });

  it('follows a link in a step on a tap without revealing its actions', async () => {
    emulateTouchScreen(true);
    const follow = vi.fn();
    render(
      <PlanChecklist
        items={[item(1, 'Reproduce'), item(2, 'Patch what step 1 found')]}
        {...noHandlers}
        links={{ exists: () => true, follow }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Go to step 1' }));
    expect(follow).toHaveBeenCalledWith({ kind: 'step', number: 1 });
    expect(screen.queryByRole('button', { name: /^More actions for step Patch/ })).toBeNull();
  });

  it('reveals the actions of a step reached with Tab, so a keyboard can use them', async () => {
    emulateTouchScreen(true);
    renderChecklist();
    const patchCheckbox = screen.getByRole('checkbox', { name: 'Done: Patch' });
    screen.getByRole('checkbox', { name: 'Done: Reproduce' }).focus();
    for (let press = 0; press < 8 && document.activeElement !== patchCheckbox; press += 1) {
      await userEvent.tab();
    }
    expect(document.activeElement).toBe(patchCheckbox);
    expect(screen.getByRole('button', { name: 'More actions for step Patch' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'More actions for step Reproduce' })).toBeNull();
  });

  it('keeps the actions shown while one of them is used', async () => {
    emulateTouchScreen(true);
    const handlers = renderChecklist();
    await userEvent.click(stepRow('Patch'));
    await chooseStepAction('Patch', 'Delete step Patch');
    expect(handlers.onDelete).toHaveBeenCalledOnce();
  });
});

describe('PlanChecklist references', () => {
  const linked = [
    item(1, 'Reproduce', { done: true, doneAt: '2026-11-27T12:21:00.000Z', doneBy: 'user' }),
    item(2, 'Patch what step 1 found, see note 2 and step 7'),
    item(3, 'Test', { startedAt: '2026-11-27T12:30:00.000Z' }),
  ];
  const exists = ({ kind, number }: { kind: string; number: number }) =>
    kind === 'step' ? number <= 3 : number <= 2;

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('turns references in a step into links that follow them without editing the step', async () => {
    const follow = vi.fn();
    render(<PlanChecklist items={linked} {...noHandlers} links={{ exists, follow }} />);
    const toStep = screen.getByRole('button', { name: 'Go to step 1' });
    expect(toStep.textContent).toBe('step 1');
    expect(screen.getByRole('button', { name: 'Go to note 2' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Go to step 7' })).toBeNull();
    await userEvent.click(toStep);
    expect(follow).toHaveBeenCalledWith({ kind: 'step', number: 1 });
    expect(screen.queryByRole('textbox', { name: 'step 2' })).toBeNull();
  });

  it('still edits a step with links, showing its plain text while it is edited', async () => {
    render(<PlanChecklist items={linked} {...noHandlers} links={{ exists, follow: vi.fn() }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit step 2' }));
    const field = screen.getByRole('textbox', { name: 'step 2' });
    expect((field as HTMLTextAreaElement).value).toBe(
      'Patch what step 1 found, see note 2 and step 7',
    );
    expect(screen.queryByRole('button', { name: 'Go to step 1' })).toBeNull();
  });

  it('keeps the text of a step without references inside its edit button', () => {
    render(<PlanChecklist items={linked} {...noHandlers} links={{ exists, follow: vi.fn() }} />);
    expect(screen.getByRole('button', { name: 'Edit step 3' }).textContent).toBe('Test');
  });

  it('starts no drag when a reference link is pressed', () => {
    const onMove = vi.fn();
    render(
      <PlanChecklist
        items={linked}
        {...noHandlers}
        onMove={onMove}
        links={{ exists, follow: vi.fn() }}
      />,
    );
    const toStep = screen.getByRole('button', { name: 'Go to step 1' });
    fireEvent.pointerDown(toStep, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(toStep, { clientX: 0, clientY: 200 });
    fireEvent.pointerUp(toStep, { clientX: 0, clientY: 200 });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('opens a web address in a step or sub-step in a new tab without editing the text', async () => {
    const withAddresses = [
      item(1, 'Compare https://shop.example/a, then step 2', {
        substeps: [
          {
            id: 11,
            stepId: 1,
            position: 1,
            text: 'Variant: https://shop.example/b',
            done: false,
            doneAt: null,
            doneBy: null,
            addedBy: 'user',
            editedAt: null,
            editedBy: null,
            attachments: [],
          },
        ],
      }),
      item(2, 'Order'),
    ];
    render(
      <PlanChecklist items={withAddresses} {...noHandlers} links={{ exists, follow: vi.fn() }} />,
    );
    for (const address of ['https://shop.example/a', 'https://shop.example/b']) {
      const link = screen.getByRole('link', { name: address });
      expect(link.getAttribute('href')).toBe(address);
      expect(link.getAttribute('target')).toBe('_blank');
      await userEvent.click(link);
    }
    expect(screen.getByRole('button', { name: 'Go to step 2' })).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'step 1' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'sub-step 1.1' })).toBeNull();
  });

  it('finds the highlighted step by its number when the steps are ordered by state', () => {
    vi.useFakeTimers();
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    const { container } = render(
      <PlanChecklist
        items={linked}
        {...noHandlers}
        order="state"
        highlight={{ number: 1, key: 1 }}
      />,
    );
    const first = container.querySelector('[data-step-id="10"]');
    expect(screen.getAllByRole('listitem').indexOf(first as HTMLElement)).toBe(2);
    expect(scrolled).toEqual([first]);
    expect(first?.querySelector('.reference-flash')).not.toBeNull();
    expect(container.querySelectorAll('.reference-flash')).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(container.querySelector('.reference-flash')).toBeNull();
  });
});

describe('PlanChecklist dictation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('dictates a question about a step', async () => {
    offerSpeechRecognition();
    const onAsk = vi.fn(() => Promise.resolve());
    render(<PlanChecklist items={items} {...noHandlers} sendable onAsk={onAsk} />);
    await chooseStepAction('Patch', 'Ask about step Patch');
    const form = screen.getByRole('textbox', { name: /^Question about step/ }).closest('form');
    if (form === null) throw new Error('no question form');
    await userEvent.click(within(form).getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'Why twice', isFinal: true }]);
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Ask' }));
    expect(onAsk).toHaveBeenCalledWith(expect.any(Number), 'Why twice');
  });

  it('dictates a new step into the field and leaves adding it to the user', async () => {
    offerSpeechRecognition();
    const handlers = renderChecklist();
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'Check the logs', isFinal: true }]);
    });
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New step' });
    expect(field.value).toBe('Check the logs');
    expect(handlers.onAdd).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add step' }));
    expect(handlers.onAdd).toHaveBeenCalledWith('Check the logs', [], expect.any(String));
  });

  it('has no microphone where the browser cannot recognise speech', () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    renderChecklist();
    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
  });

  it('saves the interim words shown in the field when Enter is pressed', async () => {
    offerSpeechRecognition();
    const handlers = renderChecklist();
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New step' });
    await userEvent.type(field, 'Check');
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'the logs', isFinal: false }]);
    });
    await userEvent.type(field, '{Enter}');
    expect(handlers.onAdd).toHaveBeenCalledWith('Check the logs', [], expect.any(String));
  });

  it('offers Add step while only interim words are shown', async () => {
    offerSpeechRecognition();
    renderChecklist();
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'Check the logs', isFinal: false }]);
    });
    const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add step' });
    expect(add.disabled).toBe(false);
  });

  it('does not repeat saved words when a late final result arrives after saving', async () => {
    offerSpeechRecognition();
    renderChecklist();
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New step' });
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    const recognition = latestRecognition();
    act(() => {
      recognition.hear([{ transcript: 'Check the logs', isFinal: false }]);
    });
    await userEvent.type(field, '{Enter}');
    act(() => {
      recognition.hear([{ transcript: 'Check the logs', isFinal: true }]);
    });
    expect(field.value).toBe('');
  });

  describe('moving a step to another list', () => {
    const otherLists = [
      { id: 2, cardId: 1, name: 'Bugs', position: 2, working: false },
      { id: 3, cardId: 1, name: 'Ideas', position: 3, working: false },
    ];

    it('moves a step to the list chosen from its menu', async () => {
      const onMoveToList = vi.fn();
      render(
        <PlanChecklist
          items={items}
          {...noHandlers}
          otherLists={otherLists}
          onMoveToList={onMoveToList}
        />,
      );
      const menu = await openStepMenu('Patch');
      expect(within(menu).queryByRole('menuitem', { name: 'Ideas' })).toBeNull();
      const moveTo = within(menu).getByRole('menuitem', { name: 'Move to' });
      expect(moveTo.getAttribute('aria-expanded')).toBe('false');
      await userEvent.click(moveTo);
      expect(moveTo.getAttribute('aria-expanded')).toBe('true');
      const lists = within(menu).getByRole('menu', { name: 'Move Patch to' });
      expect(
        within(lists)
          .getAllByRole('menuitem')
          .map((entry) => entry.textContent),
      ).toEqual(['Bugs', 'Ideas']);
      expect(document.activeElement).toBe(within(lists).getByRole('menuitem', { name: 'Bugs' }));
      await userEvent.click(within(lists).getByRole('menuitem', { name: 'Ideas' }));
      expect(onMoveToList).toHaveBeenCalledWith(20, 3);
      expect(screen.queryByRole('menu')).toBeNull();
    });

    it('opens the lists beside the menu while the mouse rests on Move to and closes them after it leaves', async () => {
      render(
        <PlanChecklist
          items={items}
          {...noHandlers}
          otherLists={otherLists}
          onMoveToList={vi.fn()}
        />,
      );
      const menu = await openStepMenu('Patch');
      const moveTo = within(menu).getByRole('menuitem', { name: 'Move to' });
      await userEvent.hover(moveTo);
      const lists = within(menu).getByRole('menu', { name: 'Move Patch to' });
      expect(lists.classList.contains('step-menu-flyout')).toBe(true);
      expect(document.activeElement).not.toBe(
        within(lists).getByRole('menuitem', { name: 'Bugs' }),
      );
      await userEvent.hover(within(lists).getByRole('menuitem', { name: 'Ideas' }));
      expect(within(menu).getByRole('menu', { name: 'Move Patch to' })).toBe(lists);
      await userEvent.unhover(lists);
      await waitFor(() => {
        expect(within(menu).queryByRole('menu', { name: 'Move Patch to' })).toBeNull();
      });
    });

    it('opens the lists with the right arrow on Move to and folds them back with the left arrow', async () => {
      render(
        <PlanChecklist
          items={items}
          {...noHandlers}
          otherLists={otherLists}
          onMoveToList={vi.fn()}
        />,
      );
      const menu = await openStepMenu('Patch');
      const moveTo = within(menu).getByRole('menuitem', { name: 'Move to' });
      moveTo.focus();
      await userEvent.keyboard('{ArrowRight}');
      expect(document.activeElement?.textContent).toBe('Bugs');
      await userEvent.keyboard('{ArrowLeft}');
      expect(within(menu).queryByRole('menu', { name: 'Move Patch to' })).toBeNull();
      expect(document.activeElement).toBe(moveTo);
    });

    it('offers no move when the card has no other list', async () => {
      render(<PlanChecklist items={items} {...noHandlers} />);
      const menu = await openStepMenu('Patch');
      expect(within(menu).queryByRole('menuitem', { name: 'Move to' })).toBeNull();
      expect(within(menu).getAllByRole('menuitem')).toHaveLength(3);
    });

    it('closes the actions menu with Escape when it offers other lists', async () => {
      render(
        <PlanChecklist
          items={items}
          {...noHandlers}
          otherLists={otherLists}
          onMoveToList={vi.fn()}
        />,
      );
      const button = screen.getByRole('button', { name: 'More actions for step Test' });
      await userEvent.click(button);
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(button);
    });
  });
});

describe('PlanChecklist selecting several steps', () => {
  const steps = [
    item(1, 'Reproduce', { done: true, doneAt: '2026-11-27T12:21:00.000Z', doneBy: 'user' }),
    item(2, 'Patch'),
    item(3, 'Test', { pausedAt: '2026-11-27T12:30:00.000Z' }),
    item(4, 'Ship'),
  ];
  const otherLists = [{ id: 2, cardId: 1, name: 'Bugs', position: 2, working: false }];

  const rowOf = (text: string): HTMLElement => {
    const row = screen.getByRole('button', { name: `Edit step ${String(stepNumberOf(text))}` });
    const listItem = row.closest('li');
    if (listItem === null) throw new Error(`no step ${text}`);
    return listItem;
  };
  const stepNumberOf = (text: string) => {
    const found = steps.find((step) => step.text === text);
    if (found === undefined) throw new Error(`no step ${text}`);
    return found.position;
  };
  const selectedTexts = () =>
    screen
      .getAllByRole('listitem')
      .filter((row) => row.classList.contains('step-selected'))
      .map((row) => steps.find((step) => String(step.id) === row.dataset['stepId'])?.text);
  const toolbar = () => screen.queryByRole('toolbar', { name: 'Selected steps' });
  const shownToolbar = () => {
    const found = toolbar();
    if (found === null) throw new Error('no toolbar');
    return found;
  };

  function renderSelectable(overrides: Partial<Parameters<typeof PlanChecklist>[0]> = {}) {
    const handlers = {
      ...noHandlers,
      sendable: true,
      onSend: vi.fn(),
      onToggle: vi.fn(),
      onToggleSteps: vi.fn(),
      onSetStepStatuses: vi.fn(),
      substepActions: noSubstepActions(),
      onDeleteSteps: vi.fn(),
      onMoveStepsToList: vi.fn(),
      onMoveToList: vi.fn(),
      onRename: vi.fn(),
    };
    const view = render(
      <PlanChecklist items={steps} otherLists={otherLists} {...handlers} {...overrides} />,
    );
    return { ...handlers, view, user: userEvent.setup() };
  }

  async function selectRange(user: ReturnType<typeof userEvent.setup>, from: string, to: string) {
    await user.click(rowOf(from));
    await user.keyboard('{Shift>}');
    await user.click(rowOf(to));
    await user.keyboard('{/Shift}');
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('names each selected step as selected and announces how many are', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Patch', 'Test');
    expect(within(rowOf('Patch')).getByText('Selected')).toBeDefined();
    expect(within(rowOf('Ship')).queryByText('Selected')).toBeNull();
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
      '2 steps selected',
    );
  });

  it('selects the steps from the one clicked before to the one Shift-clicked', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Reproduce', 'Test');
    expect(selectedTexts()).toEqual(['Reproduce', 'Patch', 'Test']);
  });

  it('selects a range upwards too', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Ship', 'Patch');
    expect(selectedTexts()).toEqual(['Patch', 'Test', 'Ship']);
  });

  it('does not start editing a step that is Shift-clicked on its text', async () => {
    const { user } = renderSelectable();
    await user.click(rowOf('Reproduce'));
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'Edit step 2' }));
    await user.keyboard('{/Shift}');
    expect(screen.queryByRole('textbox', { name: 'step 2' })).toBeNull();
    expect(selectedTexts()).toEqual(['Reproduce', 'Patch']);
  });

  it('counts the step clicked first when the next one is Ctrl-clicked', async () => {
    const { user } = renderSelectable();
    await user.click(rowOf('Reproduce'));
    await user.keyboard('{Control>}');
    await user.click(rowOf('Test'));
    await user.keyboard('{/Control}');
    expect(selectedTexts()).toEqual(['Reproduce', 'Test']);
  });

  it('forgets the step clicked first after Escape or a click outside the steps', async () => {
    const { user } = renderSelectable();
    for (const leave of [() => user.keyboard('{Escape}'), () => user.click(document.body)]) {
      await user.click(rowOf('Reproduce'));
      await leave();
      await user.keyboard('{Control>}');
      await user.click(rowOf('Test'));
      expect(selectedTexts()).toEqual(['Test']);
      await user.click(rowOf('Test'));
      await user.keyboard('{/Control}');
    }
  });

  it('adds and removes single steps with Ctrl-click and Cmd-click', async () => {
    const { user } = renderSelectable();
    await user.keyboard('{Control>}');
    await user.click(rowOf('Patch'));
    await user.click(rowOf('Ship'));
    await user.keyboard('{/Control}');
    expect(selectedTexts()).toEqual(['Patch', 'Ship']);
    await user.keyboard('{Meta>}');
    await user.click(rowOf('Patch'));
    await user.keyboard('{/Meta}');
    expect(selectedTexts()).toEqual(['Ship']);
  });

  it('extends a range from the step Ctrl-clicked last', async () => {
    const { user } = renderSelectable();
    await user.keyboard('{Control>}');
    await user.click(rowOf('Reproduce'));
    await user.click(rowOf('Test'));
    await user.keyboard('{/Control}{Shift>}');
    await user.click(rowOf('Ship'));
    await user.keyboard('{/Shift}');
    expect(selectedTexts()).toEqual(['Test', 'Ship']);
  });

  it('clears the selection on a plain click and still edits the clicked step', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Reproduce', 'Test');
    await user.click(screen.getByRole('button', { name: 'Edit step 4' }));
    expect(selectedTexts()).toEqual([]);
    expect(screen.getByRole('textbox', { name: 'step 4' })).toBeDefined();
  });

  it('selects nothing from a Shift-click on the checkbox, which still ticks the step', async () => {
    const { user, onToggle } = renderSelectable();
    await user.click(rowOf('Reproduce'));
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('checkbox', { name: 'Done: Test' }));
    await user.keyboard('{/Shift}');
    expect(selectedTexts()).toEqual([]);
    expect(onToggle).toHaveBeenCalledWith(30, true);
  });

  it('selects nothing from a Shift-click on the drag handle or a step action', async () => {
    const { user } = renderSelectable();
    await user.click(rowOf('Reproduce'));
    await user.keyboard('{Shift>}');
    const grip = rowOf('Test').querySelector('.step-grip');
    if (grip === null) throw new Error('no grip');
    await user.click(grip);
    await user.click(screen.getByRole('button', { name: 'More actions for step Ship' }));
    await user.keyboard('{/Shift}');
    expect(selectedTexts()).toEqual([]);
  });

  it('shows the toolbar with the count only while two or more steps are selected', async () => {
    const { user } = renderSelectable();
    await user.keyboard('{Control>}');
    await user.click(rowOf('Patch'));
    expect(toolbar()).toBeNull();
    await user.click(rowOf('Ship'));
    await user.keyboard('{/Control}');
    expect(within(shownToolbar()).getByText('2 selected')).toBeDefined();
  });

  it('asks one question about the selected steps and shows it under the first of them', async () => {
    const onAskSteps = vi.fn(() => Promise.resolve());
    const { user, view } = renderSelectable({ onAskSteps });
    await selectRange(user, 'Patch', 'Test');
    await user.click(screen.getByRole('button', { name: 'Ask about selected steps' }));
    const field = screen.getByRole('textbox', { name: 'Question about selected steps' });
    expect(document.activeElement).toBe(field);
    await user.type(field, 'In what order?{Enter}');
    expect(onAskSteps).toHaveBeenCalledWith([20, 30], 'In what order?');
    await waitFor(() => {
      expect(toolbar()).toBeNull();
    });
    const asked = {
      id: 1,
      sessionId: 's1',
      askedBy: 'user' as const,
      itemId: 20,
      otherItemIds: [30],
      askedAt: '2026-12-15T09:00:00.000Z',
      exchanges: [{ question: 'In what order?', answer: null }],
    };
    view.rerender(
      <PlanChecklist
        items={steps}
        {...noHandlers}
        onAskSteps={onAskSteps}
        pastQuestions={[asked]}
      />,
    );
    expect(within(rowOf('Patch')).getByText(/You asked about steps 2, 3/)).toBeDefined();
    expect(
      within(rowOf('Test')).getByRole('button', { name: '1 question, step Test' }),
    ).toBeDefined();
  });

  it('closes the question about selected steps with Escape and keeps the steps selected', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Patch', 'Test');
    await user.click(screen.getByRole('button', { name: 'Ask about selected steps' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Question about selected steps' })).toBeNull();
    expect(selectedTexts()).toEqual(['Patch', 'Test']);
  });

  it('keeps the question about selected steps when asking fails', async () => {
    const { user } = renderSelectable({
      onAskSteps: vi.fn(() => Promise.reject(new Error('offline'))),
    });
    await selectRange(user, 'Patch', 'Test');
    await user.click(screen.getByRole('button', { name: 'Ask about selected steps' }));
    const field = screen.getByRole('textbox', { name: 'Question about selected steps' });
    await user.type(field, 'Why?{Enter}');
    expect((field as HTMLInputElement).value).toBe('Why?');
    expect(selectedTexts()).toEqual(['Patch', 'Test']);
  });

  it('says why nothing can be asked about selected steps while no session is live', async () => {
    const { user } = renderSelectable({ sendable: false });
    await selectRange(user, 'Patch', 'Test');
    const ask = screen.getByRole('button', { name: 'Ask about selected steps' });
    expect(ask.title).toBe('Start or open the session first');
    await user.click(ask);
    expect(screen.queryByRole('textbox', { name: 'Question about selected steps' })).toBeNull();
  });

  it('floats the toolbar above the first selected step, or below the last when no room is above', async () => {
    const { user } = renderSelectable();
    screen.getAllByRole('listitem').forEach((row, index) => {
      row.getBoundingClientRect = () => new DOMRect(0, index * 40, 300, 40);
    });
    await selectRange(user, 'Patch', 'Test');
    expect(shownToolbar().style.top).toBe('36px');
    expect(shownToolbar().dataset['side']).toBe('above');
    await selectRange(user, 'Reproduce', 'Patch');
    expect(shownToolbar().style.top).toBe('84px');
    expect(shownToolbar().dataset['side']).toBe('below');
  });

  it('clears the selection with Escape', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Patch', 'Ship');
    await user.keyboard('{Escape}');
    expect(selectedTexts()).toEqual([]);
    expect(toolbar()).toBeNull();
  });

  it('clears the selection on a click outside the steps', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Patch', 'Ship');
    await user.click(screen.getByRole('textbox', { name: 'New step' }));
    expect(selectedTexts()).toEqual([]);
  });

  it('clears the selection with its clear button', async () => {
    const { user } = renderSelectable();
    await selectRange(user, 'Patch', 'Ship');
    await user.click(within(shownToolbar()).getByRole('button', { name: 'Clear selection' }));
    expect(selectedTexts()).toEqual([]);
  });

  it('clears the selection when another list or card is shown', async () => {
    const { user, view } = renderSelectable({ selectionScope: '1:1' });
    await selectRange(user, 'Patch', 'Ship');
    view.rerender(
      <PlanChecklist
        items={steps}
        {...noHandlers}
        otherLists={otherLists}
        onMoveToList={vi.fn()}
        selectionScope="1:2"
      />,
    );
    expect(selectedTexts()).toEqual([]);
  });

  it('sends the open steps that are not paused in one call, in list order', async () => {
    const { user, onSend } = renderSelectable();
    await user.keyboard('{Control>}');
    await user.click(rowOf('Ship'));
    await user.click(rowOf('Test'));
    await user.click(rowOf('Patch'));
    await user.click(rowOf('Reproduce'));
    await user.keyboard('{/Control}');
    await user.click(
      within(shownToolbar()).getByRole('button', { name: 'Send selected steps to the session' }),
    );
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith([20, 40]);
    expect(selectedTexts()).toEqual([]);
  });

  it('says why the selected steps cannot be sent while no session is live', async () => {
    const { user, onSend } = renderSelectable({ sendable: false });
    await selectRange(user, 'Patch', 'Ship');
    const send = within(shownToolbar()).getByRole('button', {
      name: 'Send selected steps to the session',
    });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe('Start or open the session first');
    await user.click(send);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('offers no send when every selected step is done or paused', async () => {
    const { user } = renderSelectable();
    await user.keyboard('{Control>}');
    await user.click(rowOf('Reproduce'));
    await user.click(rowOf('Test'));
    await user.keyboard('{/Control}');
    expect(
      within(shownToolbar()).queryByRole('button', { name: 'Send selected steps to the session' }),
    ).toBeNull();
  });

  it('marks the open selected steps done in list order', async () => {
    const { user, onToggleSteps } = renderSelectable();
    await selectRange(user, 'Ship', 'Reproduce');
    await user.click(
      within(shownToolbar()).getByRole('button', { name: 'Mark selected steps done' }),
    );
    expect(onToggleSteps).toHaveBeenCalledWith([20, 30, 40], true);
    expect(selectedTexts()).toEqual([]);
  });

  it('offers to mark steps not done only when a selected step is done', async () => {
    const { user, onToggleSteps } = renderSelectable();
    await selectRange(user, 'Patch', 'Ship');
    expect(
      within(shownToolbar()).queryByRole('button', { name: 'Mark selected steps not done' }),
    ).toBeNull();
    await selectRange(user, 'Reproduce', 'Patch');
    await user.click(
      within(shownToolbar()).getByRole('button', { name: 'Mark selected steps not done' }),
    );
    expect(onToggleSteps).toHaveBeenCalledWith([10], false);
  });

  it('pauses the open selected steps that are not paused yet', async () => {
    const { user, onSetStepStatuses } = renderSelectable();
    await selectRange(user, 'Reproduce', 'Ship');
    await user.click(within(shownToolbar()).getByRole('button', { name: 'Pause selected steps' }));
    expect(onSetStepStatuses).toHaveBeenCalledWith([
      { itemId: 20, status: 'paused' },
      { itemId: 40, status: 'paused' },
    ]);
  });

  it('resumes the selected steps when every open one is paused', async () => {
    const paused = [
      item(1, 'Patch', { pausedAt: '2026-11-27T12:30:00.000Z' }),
      item(2, 'Test', {
        pausedAt: '2026-11-27T12:30:00.000Z',
        startedAt: '2026-11-27T12:00:00.000Z',
      }),
    ];
    const onSetStepStatuses = vi.fn();
    const user = userEvent.setup();
    render(<PlanChecklist items={paused} {...noHandlers} onSetStepStatuses={onSetStepStatuses} />);
    await user.click(screen.getByRole('button', { name: 'Edit step 1' }).closest('li') as Element);
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'Edit step 2' }).closest('li') as Element);
    await user.keyboard('{/Shift}');
    expect(screen.queryByRole('button', { name: 'Pause selected steps' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Resume selected steps' }));
    expect(onSetStepStatuses).toHaveBeenCalledWith([
      { itemId: 10, status: 'waiting' },
      { itemId: 20, status: 'in-progress' },
    ]);
  });

  it('moves the selected steps to the list chosen from the same menu a step offers', async () => {
    const { user, onMoveStepsToList } = renderSelectable();
    await selectRange(user, 'Patch', 'Test');
    await user.click(
      within(shownToolbar()).getByRole('button', { name: 'Move selected steps to another list' }),
    );
    const menu = screen.getByRole('menu', { name: 'Move selected steps to' });
    await user.click(within(menu).getByRole('menuitem', { name: 'Bugs' }));
    expect(onMoveStepsToList).toHaveBeenCalledWith([20, 30], 2);
    expect(selectedTexts()).toEqual([]);
  });

  it('offers no move when the card has no other list', async () => {
    const { user } = renderSelectable({ otherLists: [] });
    await selectRange(user, 'Patch', 'Test');
    expect(
      within(shownToolbar()).queryByRole('button', { name: 'Move selected steps to another list' }),
    ).toBeNull();
  });

  it('deletes the selected steps in list order in one go', async () => {
    const { user, onDeleteSteps, onDelete } = renderSelectable();
    await selectRange(user, 'Test', 'Patch');
    await user.click(within(shownToolbar()).getByRole('button', { name: 'Delete selected steps' }));
    expect(onDeleteSteps).toHaveBeenCalledWith([20, 30], expect.any(Function));
    expect(onDelete).not.toHaveBeenCalled();
    expect(selectedTexts()).toEqual([]);
  });

  it('extends the selection with Shift and the arrow keys from a focused step', async () => {
    const { user } = renderSelectable();
    screen.getByRole('button', { name: 'Edit step 2' }).focus();
    await user.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}');
    expect(selectedTexts()).toEqual(['Patch', 'Test', 'Ship']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit step 4' }));
    await user.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(selectedTexts()).toEqual(['Patch', 'Test']);
  });

  it('selects nothing and shows no toolbar on a touch screen', async () => {
    emulateTouchScreen(true);
    const { user } = renderSelectable();
    await user.keyboard('{Control>}');
    await user.click(rowOf('Patch'));
    await user.click(rowOf('Ship'));
    await user.keyboard('{/Control}');
    expect(selectedTexts()).toEqual([]);
    expect(toolbar()).toBeNull();
  });
});
