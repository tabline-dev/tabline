import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emulateScreenWidth } from './screen-width.ts';

const client = vi.hoisted(() => ({
  listCardFiles: vi.fn(() => Promise.resolve([])),
  downloadSessionFile: vi.fn(),
  getCard: vi.fn(),
  updateCard: vi.fn(),
  updateItem: vi.fn(),
  moveItem: vi.fn(),
  addItem: vi.fn(),
  addNote: vi.fn(),
  deleteItem: vi.fn(),
  restoreItem: vi.fn(),
  deleteNote: vi.fn(),
  restoreNote: vi.fn(),
  startSession: vi.fn(),
  listSessionCopies: vi.fn(() => Promise.resolve({ copies: [] })),
  getSessionProcess: vi.fn(() => Promise.resolve({ state: 'running' })),
  continueSession: vi.fn(),
  markDoneStepsSeen: vi.fn(),
  sendSteps: vi.fn(),
  refreshPlan: vi.fn(),
  askAboutStep: vi.fn(),
  askAboutSteps: vi.fn(),
  askAboutSubstep: vi.fn(),
  answerQuestion: vi.fn(),
  releaseQuestion: vi.fn(),
  pauseSession: vi.fn(),
  unpauseSession: vi.fn(),
  endSession: vi.fn(),
  uploadAttachment: vi.fn(),
  fetchAttachment: vi.fn(),
  addPlanList: vi.fn(),
  updatePlanList: vi.fn(),
  deletePlanList: vi.fn(),
  moveItemToList: vi.fn(),
  addSubstep: vi.fn(),
  sendSubsteps: vi.fn(),
  updateSubstep: vi.fn(),
  moveSubstep: vi.fn(),
  deleteSubstep: vi.fn(),
  restoreSubstep: vi.fn(),
  reportScreen: vi.fn(() => Promise.resolve()),
}));

const changeListeners = vi.hoisted(() => new Set<() => void>());
vi.mock('../src/api/events.ts', () => ({
  onChange: (listener: () => void) => {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },
}));
const liveRefresh = () => {
  for (const listener of changeListeners) listener();
};
vi.mock('../src/api/client.ts', () => client);
const terminalReferences = vi.hoisted(() => ({
  current: null as {
    exists: (reference: { kind: 'step' | 'note'; number: number; list?: string }) => boolean;
    follow: (reference: { kind: 'step' | 'note'; number: number; list?: string }) => void;
    describe?: (reference: { kind: 'step' | 'note'; number: number; list?: string }) => unknown;
  } | null,
}));

vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: ({
    focusOnMount,
    references,
  }: {
    focusOnMount: boolean;
    references?: typeof terminalReferences.current;
  }) => {
    terminalReferences.current = references ?? null;
    return <div data-testid="terminal-view" data-focus-on-mount={String(focusOnMount)} />;
  },
}));

const { CardEditor } = await import('../src/components/CardEditor.tsx');
const { defaultPaneLayout } = await import('../src/workbench/pane-layout.ts');
const { paneLayoutSetting } = await import('../src/workbench/settings.ts');

const view = {
  card: { id: 1, title: 'Card one', description: '', status: 'backlog', pauseAtPercent: null },
  project: { id: 1, name: 'proj', path: '/p' },
  lists: [{ id: 1, cardId: 1, name: 'Main', position: 1, working: true }] as unknown[],
  items: [] as unknown[],
  notes: [],
  sessions: [] as unknown[],
  question: null as unknown,
  pastQuestions: [] as unknown[],
};

const runningSession = {
  id: 's1',
  projectId: 1,
  cardId: 1,
  state: 'working',
  startedAt: '2026-11-27T10:00:00.000Z',
  pausedAt: null,
  lastActivityAt: '2026-11-27T10:05:00.000Z',
  lastMessage: null,
  tmuxTarget: 'tabline-1',
  tmuxSocket: 'sock',
  tmuxServerPid: 1,
  title: null,
  titleKind: null,
  claudePid: null,
  contextCardId: null,
  pausedUntil: null,
  pauseReason: null,
  contextPercent: null,
  costUsd: null,
  icon: null as string | null,
};

const onOpenSessions = vi.fn();

const pendingHeader = <button type="button">Pending header</button>;

async function chooseStepAction(stepText: string, action: string): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: `More actions for step ${stepText}` }));
  const menu = screen.getByRole('menu', { name: `Actions for ${stepText}` });
  await userEvent.click(within(menu).getByRole('menuitem', { name: action }));
}

function renderEditor(
  overrides: Partial<typeof view> & { readonly liveSessionOutOfReach?: true } = {},
  focusOnLoad = true,
  focusSwitch = false,
) {
  client.getCard.mockResolvedValue({ ...view, ...overrides });
  const onMissing = vi.fn();
  render(
    <CardEditor
      cardId={1}
      focusOnLoad={focusOnLoad}
      visible
      openedByUser
      onMissing={onMissing}
      onOpenSessions={onOpenSessions}
      pendingPhoneHeader={pendingHeader}
      focusSwitchOnLoad={focusSwitch}
    />,
  );
  return onMissing;
}

const heading = () => screen.findByRole('heading', { level: 2, name: 'Card one' });

describe('CardEditor', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    localStorage.clear();
    client.updateCard.mockResolvedValue(view);
    client.addItem.mockResolvedValue(view);
    client.addNote.mockResolvedValue(view);
  });

  describe('a question of the session', () => {
    const question = {
      id: 7,
      sessionId: 's1',
      toolUseId: 'toolu_1',
      createdAt: '2026-12-04T10:00:00.000Z',
      questions: [
        {
          question: 'Which database?',
          header: '',
          multiSelect: false,
          options: [{ label: 'SQLite', description: '' }],
        },
      ],
    };
    const startedStep = {
      id: 5,
      cardId: 1,
      listId: 1,
      position: 3,
      text: 'Cache',
      done: false,
      doneAt: null,
      doneBy: null,
      startedAt: '2026-12-04T09:00:00.000Z',
      pausedAt: null,
      substeps: [],
      addedBy: 'user',
      editedAt: null,
      editedBy: null,
      attachments: [],
    };
    const form = () => screen.findByRole('form', { name: 'The session asks' });

    it('sits under the panes in one place, whatever step is in progress', async () => {
      renderEditor({ question, items: [startedStep] });
      const shown = await form();
      expect(shown.parentElement?.className).toBe('card-editor');
      expect(shown.parentElement?.lastElementChild).toBe(shown);
      expect(shown.textContent).toContain('The session asks about step 3');
    });

    it('stays in sight with its Answer button while another pane is maximized', async () => {
      paneLayoutSetting.write({ ...defaultPaneLayout, maximized: 'terminal' });
      renderEditor({ sessions: [runningSession], question });
      expect(within(await form()).getByRole('button', { name: 'Answer' })).toBeDefined();
      expect((await form()).textContent).not.toContain('about step');
    });
  });

  it('shows the project folder name without the card number, with the path as tooltip', async () => {
    renderEditor();
    await heading();
    const origin = screen.getByText('proj');
    expect(origin.title).toBe('/p');
    expect(screen.queryByText(/#1/)).toBeNull();
  });

  describe('on a phone', () => {
    afterEach(() => {
      emulateScreenWidth(1200);
    });

    const titleLine = () => {
      const line = document.querySelector<HTMLElement>('.pane-chooser-row');
      if (line === null) throw new Error('no title line');
      return line;
    };

    const sessionsButton = async (name: string) => {
      await heading();
      return within(titleLine()).getByRole('button', { name });
    };

    const planTitleBar = () => {
      const bar = screen
        .getByRole('region', { name: 'Plan pane', hidden: true })
        .querySelector<HTMLElement>('.pane-title-bar');
      if (bar === null) throw new Error('no Plan title bar');
      return bar;
    };

    it('puts the session icon, title and state in one button before the pane switch', async () => {
      emulateScreenWidth(390);
      renderEditor({ sessions: [{ ...runningSession, icon: '🧪' }] });
      const button = await sessionsButton('Card one, working');
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
      expect(button.textContent).toBe('🧪Card one');
      expect(button.querySelector('.session-icon')?.getAttribute('aria-hidden')).toBe('true');
      expect(button.querySelector('.indicator')).not.toBeNull();
      const paneSwitch = screen.getByRole('group', { name: 'Shown pane' });
      expect(titleLine().lastElementChild).toBe(paneSwitch);
      expect(
        button.compareDocumentPosition(paneSwitch) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('keeps the title a heading the editor can focus', async () => {
      emulateScreenWidth(390);
      renderEditor();
      const title = await heading();
      expect(titleLine().contains(title)).toBe(true);
    });

    it('shows the header it is given while the card loads', () => {
      emulateScreenWidth(390);
      client.getCard.mockReturnValue(new Promise(() => undefined));
      render(
        <CardEditor
          cardId={1}
          focusOnLoad
          visible
          openedByUser
          onMissing={vi.fn()}
          onOpenSessions={vi.fn()}
          pendingPhoneHeader={pendingHeader}
          focusSwitchOnLoad={false}
        />,
      );
      expect(screen.getByRole('button', { name: 'Pending header' })).toBeDefined();
      expect(screen.getByRole('status').textContent).toBe('Loading…');
    });

    it('shows the header it is given when the card fails to load', async () => {
      emulateScreenWidth(390);
      client.getCard.mockRejectedValue(
        Object.assign(new Error('The server answered 500'), { status: 500 }),
      );
      render(
        <CardEditor
          cardId={1}
          focusOnLoad
          visible
          openedByUser
          onMissing={vi.fn()}
          onOpenSessions={vi.fn()}
          pendingPhoneHeader={pendingHeader}
          focusSwitchOnLoad={false}
        />,
      );
      await screen.findByRole('alert');
      expect(screen.getByRole('button', { name: 'Pending header' })).toBeDefined();
    });

    it('drops the given header once the card is loaded', async () => {
      emulateScreenWidth(390);
      renderEditor();
      await sessionsButton('Card one, backlog');
      expect(screen.queryByRole('button', { name: 'Pending header' })).toBeNull();
    });

    it('puts the focus on the session switch once loaded when asked to', async () => {
      emulateScreenWidth(390);
      renderEditor({ sessions: [runningSession] }, true, true);
      const button = await sessionsButton('Card one, working');
      await waitFor(() => {
        expect(document.activeElement).toBe(button);
      });
    });

    it('opens the session switcher on a tap of the title', async () => {
      emulateScreenWidth(390);
      onOpenSessions.mockReset();
      renderEditor({ sessions: [runningSession] });
      await userEvent.click(await sessionsButton('Card one, working'));
      expect(onOpenSessions).toHaveBeenCalledTimes(1);
    });

    it('takes the state of the session the server lists first, as the tab does, when two started together', async () => {
      emulateScreenWidth(390);
      renderEditor({
        sessions: [
          { ...runningSession, id: 's2', state: 'asking' },
          { ...runningSession, id: 's1', state: 'working' },
        ],
      });
      expect(await sessionsButton('Card one, needs you')).toBeDefined();
    });

    it('says the card has no session in the state of a card without one', async () => {
      emulateScreenWidth(390);
      renderEditor();
      expect(await sessionsButton('Card one, backlog')).toBeDefined();
    });

    it('keeps no header, with the status under the session name and not beside the list menu', async () => {
      emulateScreenWidth(390);
      renderEditor();
      await heading();
      expect(document.querySelector('.pane-details-row')).toBeNull();
      expect(document.querySelector('.card-editor-header')).toBeNull();
      expect(within(planTitleBar()).queryByRole('combobox')).toBeNull();
      const status = within(titleLine()).getByRole('combobox', { name: 'Status' });
      expect(status.closest('.phone-card-heading')?.textContent).toContain('Card one');
      expect(
        within(planTitleBar()).getByRole('button', { name: 'Order steps by state' }),
      ).toBeDefined();
      expect(screen.queryByText('proj')).toBeNull();
    });

    it('still edits the title from the Plan pane title bar', async () => {
      emulateScreenWidth(390);
      client.updateCard.mockResolvedValue(view);
      renderEditor();
      await heading();
      await userEvent.click(within(planTitleBar()).getByRole('button', { name: 'Edit title' }));
      const field = screen.getByRole('textbox', { name: 'title' });
      await userEvent.clear(field);
      await userEvent.type(field, 'Renamed{Enter}');
      expect(client.updateCard).toHaveBeenCalledWith(1, { title: 'Renamed' });
    });
  });

  it('keeps the project, title and status in a header above the panes on a wide screen', async () => {
    renderEditor({ sessions: [runningSession] });
    const title = await heading();
    const header = document.querySelector<HTMLElement>('.card-editor-header');
    expect(header?.contains(title)).toBe(true);
    expect(header?.contains(screen.getByRole('combobox', { name: 'Status' }))).toBe(true);
    expect(screen.queryByRole('group', { name: 'Shown pane' })).toBeNull();
    expect(screen.queryByRole('img', { name: 'State: Working' })).toBeNull();
  });

  it('shows the icon of the session before the title and in the Terminal pane title', async () => {
    renderEditor({ sessions: [{ ...runningSession, icon: '🧪' }] });
    const title = await heading();
    expect(title.querySelector('.session-icon')?.textContent).toBe('🧪');
    const terminalBar = screen
      .getByRole('region', { name: 'Terminal pane' })
      .querySelector('.pane-title-bar');
    const icon = terminalBar?.querySelector('.session-icon');
    expect(icon?.textContent).toBe('🧪');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.nextElementSibling?.textContent).toBe('Terminal');
  });

  it('takes the icon of the running session over that of an ended newer one', async () => {
    renderEditor({
      sessions: [
        { ...runningSession, id: 's2', state: 'ended', icon: '🦄' },
        { ...runningSession, icon: '🧪' },
      ],
    });
    const title = await heading();
    expect(title.querySelector('.session-icon')?.textContent).toBe('🧪');
  });

  it('shows no icon for a session without one', async () => {
    renderEditor({ sessions: [runningSession] });
    await heading();
    expect(document.querySelector('.session-icon')).toBeNull();
  });

  it('saves an edited title through updateCard', async () => {
    renderEditor();
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    const field = screen.getByRole('textbox', { name: 'title' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Renamed{Enter}');
    expect(client.updateCard).toHaveBeenCalledWith(1, { title: 'Renamed' });
  });

  it('saves a chosen status through updateCard', async () => {
    renderEditor();
    await heading();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'done');
    expect(client.updateCard).toHaveBeenCalledWith(1, { status: 'done' });
  });

  it('adds a plan step through addItem', async () => {
    renderEditor();
    await heading();
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Write tests{Enter}');
    expect(client.addItem).toHaveBeenCalledWith(1, 'Write tests', [], expect.any(String), 1);
  });

  it('uploads a file chosen for a note to this card and writes the note with it', async () => {
    const photo = {
      id: 5,
      cardId: 1,
      noteId: null,
      planItemId: null,
      substepId: null,
      name: 'photo.jpg',
      mime: 'image/jpeg',
      size: 10,
      storedName: '1/ab-photo.jpg',
      path: '/home/u/.tabline/attachments/1/ab-photo.jpg',
      createdAt: '2026-12-05T10:00:00.000Z',
      createdBy: 'user',
    };
    client.uploadAttachment.mockReturnValue({ done: Promise.resolve(photo), abort: vi.fn() });
    renderEditor();
    await heading();
    const file = new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' });
    const [, noteChooser] = screen.getAllByLabelText('Choose files');
    if (noteChooser === undefined) throw new Error('no file chooser for notes');
    fireEvent.change(noteChooser, { target: { files: [file] } });
    expect(client.uploadAttachment).toHaveBeenCalledWith(1, file, expect.any(Function));
    const add = await screen.findByRole('button', { name: 'Add note' });
    await waitFor(() => {
      expect(add.hasAttribute('disabled')).toBe(false);
    });
    await userEvent.click(add);
    expect(client.addNote).toHaveBeenCalledWith(1, '', [5], expect.any(String));
  });

  it('adds a note through addNote', async () => {
    renderEditor();
    await heading();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(client.addNote).toHaveBeenCalledWith(1, 'Seen on iOS', [], expect.any(String));
  });

  it('deletes a step and brings it back from the Undo toast', async () => {
    client.deleteItem.mockResolvedValue({ ...view, sessionNotice: 'none' });
    client.restoreItem.mockResolvedValue(view);
    renderEditor({
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await chooseStepAction('Patch', 'Delete step Patch');
    expect(client.deleteItem).toHaveBeenCalledWith(1, 7);
    const undo = await screen.findByRole('button', { name: 'Undo delete' });
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
      'Step deleted',
    );
    await userEvent.click(undo);
    expect(client.restoreItem).toHaveBeenCalledWith(1, 7);
    await waitFor(() => {
      expect(screen.queryByText('Step deleted')).toBeNull();
    });
  });

  it('moves focus to Undo inside the Plan pane after a step is deleted', async () => {
    client.deleteItem.mockResolvedValue({ ...view, sessionNotice: 'none' });
    renderEditor({
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await chooseStepAction('Patch', 'Delete step Patch');
    const undo = await screen.findByRole('button', { name: 'Undo delete' });
    await waitFor(() => {
      expect(document.activeElement).toBe(undo);
    });
    expect(screen.getByRole('region', { name: 'Plan pane' }).contains(undo)).toBe(true);
  });

  it('says the session was not told when a step in progress is deleted and the pane check failed', async () => {
    client.deleteItem.mockResolvedValue({ ...view, sessionNotice: 'not-told' });
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
          startedAt: '2026-11-27T10:01:00.000Z',
          pausedAt: null,
        },
      ] as never[],
    });
    await heading();
    await chooseStepAction('Patch', 'Delete step Patch');
    await screen.findByRole('button', { name: 'Undo delete' });
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
      'Step deleted; the session was not told',
    );
  });

  it('says the session was interrupted but not told why when only the Escape reached it', async () => {
    client.deleteItem.mockResolvedValue({ ...view, sessionNotice: 'interrupted' });
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
          startedAt: '2026-11-27T10:01:00.000Z',
          pausedAt: null,
        },
      ] as never[],
    });
    await heading();
    await chooseStepAction('Patch', 'Delete step Patch');
    await screen.findByRole('button', { name: 'Undo delete' });
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
      'Step deleted; the session was interrupted but not told why',
    );
  });

  it('offers the undo of a deleted note inside the Notes pane', async () => {
    client.deleteNote.mockResolvedValue(view);
    renderEditor({
      notes: [
        {
          id: 9,
          cardId: 1,
          author: 'user',
          body: 'Old',
          createdAt: '2026-11-27T10:00:00.000Z',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    const undo = await screen.findByRole('button', { name: 'Undo delete' });
    expect(screen.getByRole('region', { name: 'Notes pane' }).contains(undo)).toBe(true);
  });

  describe('step statuses', () => {
    afterEach(() => {
      emulateScreenWidth(1200);
    });
    const step = (id: number, position: number, text: string, overrides: object = {}) => ({
      id,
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
      addedBy: 'user',
      editedAt: null,
      editedBy: null,
      substeps: [],
      attachments: [],
      ...overrides,
    });
    const titleBar = () => {
      const bar = screen
        .getByRole('region', { name: 'Plan pane' })
        .querySelector('.pane-title-bar');
      if (!(bar instanceof HTMLElement)) throw new Error('missing title bar');
      return bar;
    };
    const stepTexts = () =>
      screen
        .queryAllByRole('listitem')
        .map((row) => row.querySelector('.editable')?.textContent)
        .filter((text) => text !== undefined);

    it('offers no step status filter and ignores a filter the device stored before', async () => {
      localStorage.setItem('tracker.stepFilter', 'done');
      renderEditor({
        items: [
          step(7, 1, 'Patch', { done: true, doneAt: '2026-11-27T10:00:00.000Z' }),
          step(8, 2, 'Ship'),
        ] as never[],
      });
      await heading();
      expect(within(titleBar()).queryByRole('combobox')).toBeNull();
      expect(stepTexts()).toEqual(['Patch', 'Ship']);
    });

    it('pauses a step from its actions and resumes it from the same place', async () => {
      client.updateItem.mockResolvedValue(view);
      renderEditor({
        items: [
          step(7, 1, 'Patch'),
          step(8, 2, 'Ship', { pausedAt: '2026-11-27T10:00:00.000Z' }),
        ] as never[],
      });
      await heading();
      expect(screen.queryByRole('button', { name: 'Status of Patch' })).toBeNull();
      await chooseStepAction('Patch', 'Pause step Patch');
      expect(client.updateItem).toHaveBeenCalledWith(1, 7, { status: 'paused' });
      await chooseStepAction('Ship', 'Resume step Ship');
      expect(client.updateItem).toHaveBeenCalledWith(1, 8, { status: 'waiting' });
    });

    it('numbers the steps queued for the live session in the order they were sent', async () => {
      renderEditor({
        sessions: [{ ...runningSession, runStartedAt: runningSession.startedAt }],
        items: [
          step(7, 1, 'Patch', { sentAt: '2026-11-27T10:03:00.000Z' }),
          step(8, 2, 'Ship', { sentAt: '2026-11-27T10:02:00.000Z' }),
          step(9, 3, 'Announce', { awaitingSend: true }),
        ] as never[],
      });
      await heading();
      const markOf = (text: string) =>
        screen
          .getByText(text)
          .closest('li')
          ?.querySelector('.step-mark [aria-label]')
          ?.getAttribute('aria-label');
      expect(['Patch', 'Ship', 'Announce'].map(markOf)).toEqual([
        'Queued, number 2',
        'Queued, number 1',
        'Up next',
      ]);
    });

    it('says a step sent before the session ended was not taken', async () => {
      renderEditor({
        sessions: [{ ...runningSession, state: 'ended', runStartedAt: runningSession.startedAt }],
        items: [step(7, 1, 'Patch', { sentAt: '2026-11-27T10:03:00.000Z' })] as never[],
      });
      await heading();
      expect(screen.getByLabelText('Sent, not taken, clear the mark')).toBeDefined();
    });

    it('shows a step sent to a live session out of reach as plainly queued, without a place', async () => {
      renderEditor({
        sessions: [{ ...runningSession, state: 'ended', runStartedAt: runningSession.startedAt }],
        liveSessionOutOfReach: true,
        items: [step(7, 1, 'Patch', { sentAt: '2026-11-27T10:03:00.000Z' })] as never[],
      });
      await heading();
      const mark = screen.getByText('Patch').closest('li')?.querySelector('.step-mark [title]');
      expect(mark?.textContent).toBe('');
      expect(mark?.getAttribute('aria-label')).toBe('Queued');
      expect(mark?.getAttribute('title')).toBe('Sent to the session, waiting for its turn');
      expect(screen.queryByLabelText('Sent, not taken, clear the mark')).toBeNull();
    });

    it('offers Send open steps for a step whose pause is missing', async () => {
      const unknownPause: Record<string, unknown> = step(7, 1, 'Patch');
      delete unknownPause['pausedAt'];
      renderEditor({ sessions: [runningSession], items: [unknownPause] as never[] });
      await heading();
      expect(within(titleBar()).getByRole('button', { name: 'Send open steps' })).toBeDefined();
    });

    it('offers no Send open steps when every open step is paused', async () => {
      renderEditor({
        sessions: [runningSession],
        items: [step(7, 1, 'Patch', { pausedAt: '2026-11-27T10:00:00.000Z' })] as never[],
      });
      await heading();
      expect(within(titleBar()).queryByRole('button', { name: 'Send open steps' })).toBeNull();
    });
  });

  it('orders the steps by state from the order icon in the Plan title bar and remembers it', async () => {
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: true,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
        {
          id: 8,
          cardId: 1,
          listId: 1,
          position: 2,
          text: 'Ship',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    const titleBar = () => {
      const bar = screen
        .getByRole('region', { name: 'Plan pane' })
        .querySelector('.pane-title-bar');
      if (!(bar instanceof HTMLElement)) throw new Error('missing title bar');
      return bar;
    };
    const order = () => within(titleBar()).getByRole('button', { name: 'Order steps by state' });
    const stepTexts = () =>
      screen
        .getAllByRole('listitem')
        .map((row) => row.querySelector('.editable')?.textContent)
        .filter((text) => text === 'Patch' || text === 'Ship');
    expect(order().getAttribute('aria-pressed')).toBe('false');
    expect(order().title).toBe('Steps as added; order them by state');
    expect(stepTexts()).toEqual(['Patch', 'Ship']);
    await userEvent.click(order());
    expect(stepTexts()).toEqual(['Ship', 'Patch']);
    expect(order().getAttribute('aria-pressed')).toBe('true');
    expect(order().title).toBe('Steps by state; show them as added');
    expect(localStorage.getItem('tracker.stepOrder')).toBe('state');
    await userEvent.click(order());
    expect(stepTexts()).toEqual(['Patch', 'Ship']);
    expect(localStorage.getItem('tracker.stepOrder')).toBe('added');
  });

  it('puts the show-all-files toggle in the Files title bar', async () => {
    renderEditor({ items: [] as never[] });
    await heading();
    const bar = screen.getByRole('region', { name: 'Files pane' }).querySelector('.pane-title-bar');
    expect(bar).not.toBeNull();
    expect(
      within(bar as HTMLElement).getByRole('button', { name: 'Show all session files' }),
    ).toBeDefined();
  });

  it('puts Send open steps as an icon in the Plan title bar', async () => {
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    const bar = screen.getByRole('region', { name: 'Plan pane' }).querySelector('.pane-title-bar');
    if (!(bar instanceof HTMLElement)) throw new Error('missing title bar');
    const send = within(bar).getByRole('button', { name: 'Send open steps' });
    expect(send.textContent).toBe('');
    expect(send.title).toBe('Send every open step to the session');
  });

  it('deletes a note and brings it back from the Undo toast', async () => {
    client.deleteNote.mockResolvedValue(view);
    client.restoreNote.mockResolvedValue(view);
    renderEditor({
      notes: [
        {
          id: 9,
          cardId: 1,
          author: 'user',
          body: 'Old',
          createdAt: '2026-11-27T10:00:00.000Z',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(client.deleteNote).toHaveBeenCalledWith(1, 9);
    await userEvent.click(await screen.findByRole('button', { name: 'Undo delete' }));
    expect(client.restoreNote).toHaveBeenCalledWith(1, 9);
  });

  it('sends every open step from the Plan title bar and says a working session queued them', async () => {
    client.sendSteps.mockResolvedValue({ queued: true });
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Send open steps' }));
    expect(client.sendSteps).toHaveBeenCalledWith(1, [], 1);
    const status = await screen.findByText('Queued for the session');
    expect(status.closest('.pane-title-group')).not.toBeNull();
    expect(status.previousElementSibling?.getAttribute('aria-label')).toBe('Send open steps');
    expect(status.className).toBe('visually-hidden');
  });

  it('asks the session about a step and says it was asked', async () => {
    client.askAboutStep.mockResolvedValue({ queued: false });
    renderEditor({
      sessions: [{ ...runningSession, state: 'idle' }],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await chooseStepAction('Patch', 'Ask about step Patch');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Question about step Patch' }),
      'Which file?{Enter}',
    );
    expect(client.askAboutStep).toHaveBeenCalledWith(1, 7, 'Which file?', undefined);
    expect((await screen.findByText('Asked the session')).className).toBe('send-status');
  });

  it('keeps steps from being sent while the session is paused and says why', async () => {
    renderEditor({
      sessions: [{ ...runningSession, state: 'paused', pauseReason: 'manual' }],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    const send = screen.getByRole('button', { name: 'Send open steps' });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe('The session is paused; resume it first');
    await userEvent.click(send);
    expect(client.sendSteps).not.toHaveBeenCalled();
  });

  it('sends one step from its row', async () => {
    client.sendSteps.mockResolvedValue({ queued: false });
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Send step Patch to the session' }));
    expect(client.sendSteps).toHaveBeenCalledWith(1, [7], 1);
    expect(await screen.findByText('Sent to the session')).toBeDefined();
  });

  it('sends one sub-step, or all the open ones, from the rows of its step', async () => {
    client.sendSubsteps.mockResolvedValue({ queued: true });
    const part = (id: number, position: number, text: string) => ({
      id,
      stepId: 7,
      position,
      text,
      done: false,
      doneAt: null,
      doneBy: null,
      addedBy: 'user',
      editedAt: null,
      editedBy: null,
      attachments: [],
    });
    renderEditor({
      sessions: [runningSession],
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [part(71, 1, 'Schema'), part(72, 2, 'Routes')],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    await userEvent.click(
      screen.getByRole('button', { name: 'Send sub-step Routes to the session' }),
    );
    expect(client.sendSubsteps).toHaveBeenLastCalledWith(1, 7, [72]);
    expect(await screen.findByText('Queued for the session')).toBeDefined();
    expect(screen.getByText('Queued for the session').className).toBe('send-status');
    await userEvent.click(
      screen.getByRole('button', { name: 'Send open sub-steps of Patch to the session' }),
    );
    expect(client.sendSubsteps).toHaveBeenLastCalledWith(1, 7, []);
  });

  it('keeps Send open steps unavailable until a session is live', async () => {
    renderEditor({
      items: [
        {
          id: 7,
          cardId: 1,
          listId: 1,
          position: 1,
          text: 'Patch',
          done: false,
          doneAt: null,
          doneBy: null,
          pausedAt: null,
          editedAt: null,
          editedBy: null,
          substeps: [],
          addedBy: 'user',
          attachments: [],
        },
      ] as never[],
    });
    await heading();
    const send = screen.getByRole('button', { name: 'Send open steps' });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe('Start or open the session first');
    await userEvent.click(send);
    expect(client.sendSteps).not.toHaveBeenCalled();
  });

  it('puts Refresh steps from the session as an icon in the Plan title bar, even with no steps', async () => {
    renderEditor({ sessions: [runningSession] });
    await heading();
    const bar = screen.getByRole('region', { name: 'Plan pane' }).querySelector('.pane-title-bar');
    if (!(bar instanceof HTMLElement)) throw new Error('missing title bar');
    const refresh = within(bar).getByRole('button', { name: 'Refresh steps from the session' });
    expect(refresh.textContent).toBe('');
    expect(refresh.getAttribute('aria-disabled')).toBe('false');
    expect(refresh.title).toBe('Ask the session to bring the steps up to date');
  });

  it('asks a working session to refresh the steps and says the request was queued', async () => {
    client.refreshPlan.mockResolvedValue({ queued: true });
    renderEditor({ sessions: [runningSession] });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh steps from the session' }));
    expect(client.refreshPlan).toHaveBeenCalledWith(1);
    const status = await screen.findByText('Refresh queued for the session');
    expect(status.closest('.pane-title-group')).not.toBeNull();
  });

  it('says the session was asked to refresh the steps when it was idle', async () => {
    client.refreshPlan.mockResolvedValue({ queued: false });
    renderEditor({ sessions: [{ ...runningSession, state: 'idle' }] });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh steps from the session' }));
    expect(await screen.findByText('Asked the session to refresh the steps')).toBeDefined();
  });

  it('keeps Refresh steps from the session unavailable until a session is live', async () => {
    renderEditor();
    await heading();
    const refresh = screen.getByRole('button', { name: 'Refresh steps from the session' });
    expect(refresh.getAttribute('aria-disabled')).toBe('true');
    expect(refresh.title).toBe('Start or open the session first');
    await userEvent.click(refresh);
    expect(client.refreshPlan).not.toHaveBeenCalled();
  });

  it('shows the alert when saving the status fails', async () => {
    client.updateCard.mockRejectedValue(new Error('The server answered 500'));
    renderEditor();
    await heading();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'done');
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
  });

  it('shows the alert when adding a note fails', async () => {
    client.addNote.mockRejectedValue(new Error('offline'));
    renderEditor();
    await heading();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect((await screen.findByRole('alert')).textContent).toBe('offline');
  });

  it('shows the plan, the notes and the terminal in panes of their own', async () => {
    renderEditor();
    await heading();
    const cardPane = screen.getByRole('region', { name: 'Plan pane' });
    const notesPane = screen.getByRole('region', { name: 'Notes pane' });
    const terminalPane = screen.getByRole('region', { name: 'Terminal pane' });
    expect(within(cardPane).queryAllByRole('heading', { level: 3 })).toEqual([]);
    expect(within(cardPane).getByRole('textbox', { name: 'New step' })).toBeDefined();
    expect(within(notesPane).getByRole('textbox', { name: 'New note' })).toBeDefined();
    expect(within(cardPane).queryByRole('textbox', { name: 'New note' })).toBeNull();
    expect(within(cardPane).getByText('Sessions (0)')).toBeDefined();
    expect(within(terminalPane).getByRole('button', { name: 'Start session' })).toBeDefined();
  });

  it('neither shows nor edits the card description, even when the card has one', async () => {
    renderEditor({ card: { ...view.card, description: 'Written long ago' } });
    await heading();
    expect(screen.queryByText('Written long ago')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit description' })).toBeNull();
    expect(screen.queryByText('Add a description')).toBeNull();
  });

  it('leaves the session settings to the editor tab, out of the Terminal pane', async () => {
    renderEditor({ sessions: [runningSession] });
    await heading();
    expect(screen.queryByRole('button', { name: /^Session settings/ })).toBeNull();
  });

  it('focuses the card heading once loaded', async () => {
    renderEditor();
    const loaded = await heading();
    await waitFor(() => {
      expect(document.activeElement).toBe(loaded);
    });
  });

  it('leaves the focus alone when opened without taking focus', async () => {
    renderEditor({}, false);
    await heading();
    expect(document.activeElement).toBe(document.body);
  });

  it('gives the focus to the terminal instead of the heading when it attaches by itself', async () => {
    renderEditor({ sessions: [runningSession] });
    const terminal = await screen.findByTestId('terminal-view');
    expect(terminal.dataset['focusOnMount']).toBe('true');
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 2 }));
  });

  it('attaches the terminal without focusing it when opened without taking focus', async () => {
    renderEditor({ sessions: [runningSession] }, false);
    const terminal = await screen.findByTestId('terminal-view');
    expect(terminal.dataset['focusOnMount']).toBe('false');
  });

  it('focuses the heading when the card pane is maximized over a terminal that attaches', async () => {
    localStorage.setItem(
      'tracker.paneLayout',
      JSON.stringify({ ...defaultPaneLayout, maximized: 'card' }),
    );
    renderEditor({ sessions: [runningSession] });
    const loaded = await heading();
    await waitFor(() => {
      expect(document.activeElement).toBe(loaded);
    });
    expect(screen.getByTestId('terminal-view').dataset['focusOnMount']).toBe('false');
  });

  it('stays open when Escape is pressed outside a field', async () => {
    const onMissing = renderEditor();
    await heading();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByRole('heading', { level: 2, name: 'Card one' })).toBeDefined();
    expect(onMissing).not.toHaveBeenCalled();
  });

  it('announces loading with role status', () => {
    client.getCard.mockReturnValue(new Promise(() => undefined));
    render(
      <CardEditor
        cardId={1}
        focusOnLoad
        visible
        openedByUser
        onMissing={vi.fn()}
        onOpenSessions={vi.fn()}
        pendingPhoneHeader={pendingHeader}
        focusSwitchOnLoad={false}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });

  it('reports a card the server no longer has', async () => {
    client.getCard.mockRejectedValue(Object.assign(new Error('No card 1'), { status: 404 }));
    const onMissing = vi.fn();
    render(
      <CardEditor
        cardId={1}
        focusOnLoad
        visible
        openedByUser
        onMissing={onMissing}
        onOpenSessions={vi.fn()}
        pendingPhoneHeader={pendingHeader}
        focusSwitchOnLoad={false}
      />,
    );
    await waitFor(() => {
      expect(onMissing).toHaveBeenCalledTimes(1);
    });
  });

  it('shows no given phone header on a wide screen while the card loads', () => {
    client.getCard.mockReturnValue(new Promise(() => undefined));
    render(
      <CardEditor
        cardId={1}
        focusOnLoad
        visible
        openedByUser
        onMissing={vi.fn()}
        onOpenSessions={vi.fn()}
        pendingPhoneHeader={pendingHeader}
        focusSwitchOnLoad={false}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Pending header' })).toBeNull();
  });

  it('shows other load failures without closing', async () => {
    client.getCard.mockRejectedValue(
      Object.assign(new Error('The server answered 500'), { status: 500 }),
    );
    const onMissing = vi.fn();
    render(
      <CardEditor
        cardId={1}
        focusOnLoad
        visible
        openedByUser
        onMissing={onMissing}
        onOpenSessions={vi.fn()}
        pendingPhoneHeader={pendingHeader}
        focusSwitchOnLoad={false}
      />,
    );
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(onMissing).not.toHaveBeenCalled();
  });

  describe('acting on several selected steps', () => {
    const openStep = (id: number, position: number, text: string) => ({
      id,
      cardId: 1,
      listId: 1,
      position,
      text,
      done: false,
      doneAt: null,
      doneBy: null,
      startedAt: null,
      pausedAt: null,
      editedAt: null,
      editedBy: null,
      substeps: [],
      addedBy: 'user',
      attachments: [],
    });
    const twoSteps = [openStep(7, 1, 'Patch'), openStep(8, 2, 'Test')] as never[];
    const rowOf = (position: number) => {
      const row = screen
        .getByRole('button', { name: `Edit step ${String(position)}` })
        .closest('li');
      if (row === null) throw new Error(`no step ${String(position)}`);
      return row;
    };
    const selectBoth = async () => {
      const user = userEvent.setup();
      await heading();
      await user.click(rowOf(1));
      await user.keyboard('{Shift>}');
      await user.click(rowOf(2));
      await user.keyboard('{/Shift}');
      return within(screen.getByRole('toolbar', { name: 'Selected steps' }));
    };

    it('sends the selected steps in one request, in list order', async () => {
      client.sendSteps.mockResolvedValue({ queued: false });
      renderEditor({ sessions: [runningSession], items: twoSteps });
      const toolbar = await selectBoth();
      await userEvent.click(
        toolbar.getByRole('button', { name: 'Send selected steps to the session' }),
      );
      expect(client.sendSteps).toHaveBeenCalledTimes(1);
      expect(client.sendSteps).toHaveBeenCalledWith(1, [7, 8], 1);
      expect(await screen.findByText('Sent to the session')).toBeDefined();
    });

    it('asks one question about the selected steps', async () => {
      client.askAboutSteps.mockResolvedValue({ queued: true });
      renderEditor({ sessions: [runningSession], items: twoSteps });
      const toolbar = await selectBoth();
      await userEvent.click(toolbar.getByRole('button', { name: 'Ask about selected steps' }));
      await userEvent.type(toolbar.getByRole('textbox'), 'In what order?{Enter}');
      expect(client.askAboutSteps).toHaveBeenCalledWith(1, [7, 8], 'In what order?');
      expect(await screen.findByText('Question queued for the session')).toBeDefined();
    });

    it('marks each selected step done, one after another in list order', async () => {
      client.updateItem.mockResolvedValue(view);
      renderEditor({ items: twoSteps });
      const toolbar = await selectBoth();
      await userEvent.click(toolbar.getByRole('button', { name: 'Mark selected steps done' }));
      await waitFor(() => {
        expect(client.updateItem).toHaveBeenCalledTimes(2);
      });
      expect(client.updateItem.mock.calls).toEqual([
        [1, 7, { done: true }],
        [1, 8, { done: true }],
      ]);
    });

    it('shows the error of a step that could not be changed', async () => {
      client.updateItem.mockRejectedValue(new Error('Step not found'));
      renderEditor({ items: twoSteps });
      const toolbar = await selectBoth();
      await userEvent.click(toolbar.getByRole('button', { name: 'Pause selected steps' }));
      expect((await screen.findByRole('alert')).textContent).toBe('Step not found');
      expect(client.updateItem).toHaveBeenCalledTimes(1);
    });

    it('moves each selected step to the chosen list in list order', async () => {
      client.moveItemToList.mockResolvedValue(view);
      renderEditor({
        lists: [
          { id: 1, cardId: 1, name: 'Main', position: 1, working: true },
          { id: 2, cardId: 1, name: 'Bugs', position: 2, working: false },
        ],
        items: twoSteps,
      });
      const toolbar = await selectBoth();
      await userEvent.click(
        toolbar.getByRole('button', { name: 'Move selected steps to another list' }),
      );
      await userEvent.click(screen.getByRole('menuitem', { name: 'Bugs' }));
      await waitFor(() => {
        expect(client.moveItemToList).toHaveBeenCalledTimes(2);
      });
      expect(client.moveItemToList.mock.calls).toEqual([
        [1, 7, 2],
        [1, 8, 2],
      ]);
    });

    it('deletes the selected steps and brings them all back from one Undo toast', async () => {
      client.deleteItem.mockResolvedValue({ ...view, sessionNotice: 'none' });
      client.restoreItem.mockResolvedValue(view);
      renderEditor({ items: twoSteps });
      const toolbar = await selectBoth();
      await userEvent.click(toolbar.getByRole('button', { name: 'Delete selected steps' }));
      const undo = await screen.findByRole('button', { name: 'Undo delete' });
      expect(client.deleteItem.mock.calls).toEqual([
        [1, 7],
        [1, 8],
      ]);
      expect(screen.getAllByRole('button', { name: 'Undo delete' })).toHaveLength(1);
      expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
        '2 steps deleted',
      );
      await userEvent.click(undo);
      await waitFor(() => {
        expect(client.restoreItem).toHaveBeenCalledTimes(2);
      });
      expect(client.restoreItem.mock.calls).toEqual([
        [1, 7],
        [1, 8],
      ]);
    });

    it('says when the session was not told about a step deleted with others', async () => {
      client.deleteItem
        .mockResolvedValueOnce({ ...view, sessionNotice: 'none' })
        .mockResolvedValueOnce({ ...view, sessionNotice: 'not-told' });
      renderEditor({ items: twoSteps });
      const toolbar = await selectBoth();
      await userEvent.click(toolbar.getByRole('button', { name: 'Delete selected steps' }));
      await screen.findByRole('button', { name: 'Undo delete' });
      expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
        '2 steps deleted; the session was not told',
      );
    });
  });
});

describe('CardEditor references', () => {
  const step = (id: number, position: number, text: string) => ({
    id,
    cardId: 1,
    listId: 1,
    position,
    text,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    substeps: [],
    attachments: [],
  });
  const note = (id: number, body: string) => ({
    id,
    cardId: 1,
    author: 'user',
    body,
    createdAt: '2026-11-27T10:00:00.000Z',
    attachments: [],
  });
  const linkedCard = {
    items: [step(70, 1, 'Reproduce'), step(80, 2, 'Patch as note 1 says')] as never[],
    notes: [note(5, 'Crashes on iOS, see step 2'), note(9, 'Plain note')] as never[],
  };

  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.listSessionCopies.mockResolvedValue({ copies: [] });
    client.getSessionProcess.mockResolvedValue({ state: 'running' });
    localStorage.clear();
    terminalReferences.current = null;
  });

  afterEach(() => {
    emulateScreenWidth(1200);
  });

  const paneElement = (name: string) => {
    const pane = document.querySelector<HTMLElement>(`section.pane-${name}`);
    if (pane === null) throw new Error(`no ${name} pane`);
    return pane;
  };
  const planPane = () => paneElement('card');
  const notesPane = () => paneElement('notes');
  const stepRow = (id: number) => planPane().querySelector(`[data-step-id="${String(id)}"]`);
  const noteRow = (id: number) => notesPane().querySelector(`[data-note-id="${String(id)}"]`);
  const clientCallsBesidesLoading = () =>
    Object.entries(client)
      .filter(
        ([name]) =>
          !['getCard', 'listSessionCopies', 'getSessionProcess', 'listCardFiles'].includes(name),
      )
      .flatMap(([, mock]) => mock.mock.calls);

  it('highlights the step a note links to, changing nothing', async () => {
    renderEditor(linkedCard);
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Go to step 2' }));
    expect(stepRow(80)?.querySelector('.reference-flash')).not.toBeNull();
    expect(stepRow(70)?.querySelector('.reference-flash')).toBeNull();
    expect(clientCallsBesidesLoading()).toEqual([]);
  });

  it('highlights the note a step links to', async () => {
    renderEditor(linkedCard);
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Go to note 1' }));
    expect(noteRow(5)?.querySelector('.reference-flash')).not.toBeNull();
    expect(noteRow(9)?.querySelector('.reference-flash')).toBeNull();
  });

  it('brings back the Plan pane when another pane is maximized over it', async () => {
    localStorage.setItem(
      'tracker.paneLayout',
      JSON.stringify({ ...defaultPaneLayout, maximized: 'notes' }),
    );
    renderEditor(linkedCard);
    await heading();
    expect(planPane().hidden).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Go to step 2' }));
    expect(planPane().hidden).toBe(false);
    expect(stepRow(80)?.querySelector('.reference-flash')).not.toBeNull();
  });

  it('switches the phone to the Plan pane to show a linked step', async () => {
    emulateScreenWidth(390);
    localStorage.setItem('tracker.phonePanes', JSON.stringify([[1, 'notes', 'user']]));
    renderEditor(linkedCard);
    await heading();
    const shown = within(screen.getByRole('group', { name: 'Shown pane' }));
    expect(shown.getByRole('button', { name: 'Notes' }).getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Go to step 2' }));
    expect(shown.getByRole('button', { name: 'Plan' }).getAttribute('aria-pressed')).toBe('true');
    expect(stepRow(80)?.querySelector('.reference-flash')).not.toBeNull();
  });

  it('lets the terminal link only the steps and notes of its own card', async () => {
    renderEditor({ ...linkedCard, sessions: [runningSession] });
    await screen.findByTestId('terminal-view');
    const references = terminalReferences.current;
    if (references === null) throw new Error('the terminal got no references');
    expect(references.exists({ kind: 'step', number: 2 })).toBe(true);
    expect(references.exists({ kind: 'step', number: 3 })).toBe(false);
    expect(references.exists({ kind: 'note', number: 2 })).toBe(true);
    expect(references.exists({ kind: 'note', number: 3 })).toBe(false);
    act(() => {
      references.follow({ kind: 'note', number: 2 });
    });
    expect(noteRow(9)?.querySelector('.reference-flash')).not.toBeNull();
  });
});

describe('CardEditor plan lists', () => {
  const listed = (id: number, listId: number, position: number, text: string, done = false) => ({
    id,
    cardId: 1,
    listId,
    position,
    text,
    done,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    substeps: [],
    attachments: [],
  });
  const withLists = {
    lists: [
      { id: 1, cardId: 1, name: 'Main', position: 1, working: true },
      { id: 2, cardId: 1, name: 'Bugs', position: 2, working: false },
    ],
    items: [
      listed(10, 1, 1, 'Reproduce', true),
      listed(11, 1, 2, 'Patch'),
      listed(20, 2, 1, 'Crash on save'),
    ],
  };
  const stepTexts = () =>
    screen
      .getAllByRole('checkbox', { name: /^Done: / })
      .map((box) => box.getAttribute('aria-label'));
  const planPane = () => screen.getByRole('region', { name: 'Plan pane', hidden: true });
  const planTitleBar = () => {
    const bar = planPane().querySelector('.pane-title-bar');
    if (!(bar instanceof HTMLElement)) throw new Error('missing title bar');
    return bar;
  };
  const listButton = () => within(planTitleBar()).getByRole('button', { name: /^Plan list: / });
  const showList = async (name: string) => {
    await userEvent.click(listButton());
    await userEvent.click(screen.getByRole('menuitemradio', { name }));
  };

  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    localStorage.clear();
    client.addItem.mockResolvedValue({ ...view, ...withLists });
    client.updatePlanList.mockResolvedValue({ ...view, ...withLists });
    client.moveItemToList.mockResolvedValue({ ...view, ...withLists });
    client.listCardFiles.mockResolvedValue([]);
  });

  afterEach(() => {
    emulateScreenWidth(1200);
  });

  it('shows the working list first and the steps of another list chosen in the list menu', async () => {
    renderEditor(withLists);
    await heading();
    expect(stepTexts()).toEqual(['Done: Reproduce', 'Done: Patch']);
    await showList('Bugs');
    expect(stepTexts()).toEqual(['Done: Crash on save']);
    expect(listButton().getAttribute('aria-label')).toBe('Plan list: Bugs');
  });

  it('shows the steps of every list under its name, and one list again by a click on the name', async () => {
    renderEditor(withLists);
    await heading();
    await showList('All lists');
    const section = (name: string) => screen.getByRole('region', { name: `List ${name}` });
    expect(
      within(section('Main'))
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('aria-label')),
    ).toEqual(['Done: Reproduce', 'Done: Patch']);
    expect(
      within(section('Bugs')).getByRole('checkbox', { name: 'Done: Crash on save' }),
    ).toBeDefined();
    expect(screen.getAllByRole('textbox', { name: 'New step' })).toHaveLength(1);
    await userEvent.click(within(section('Bugs')).getByRole('button', { name: 'Bugs' }));
    expect(listButton().getAttribute('aria-label')).toBe('Plan list: Bugs');
  });

  it('adds a step written under All lists to the working list and sends the open steps of it', async () => {
    client.sendSteps.mockResolvedValue({ queued: false });
    renderEditor({ ...withLists, sessions: [runningSession] });
    await heading();
    await showList('All lists');
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Deploy{Enter}');
    expect(client.addItem).toHaveBeenCalledWith(1, 'Deploy', [], expect.any(String), 1);
    await userEvent.click(screen.getByRole('button', { name: 'Send open steps' }));
    expect(client.sendSteps).toHaveBeenCalledWith(1, [], 1);
  });

  it('counts the steps a session did in another list and reports them once that list has shown them', async () => {
    client.markDoneStepsSeen.mockResolvedValue({});
    const done = {
      ...listed(20, 2, 1, 'Crash on save', true),
      doneUnseen: true,
      doneAt: '2026-12-15T10:00:00.000Z',
      doneBy: 's1',
    };
    const started = { ...listed(21, 2, 2, 'Slow start'), startedAt: '2026-12-15T10:01:00.000Z' };
    renderEditor({ ...withLists, items: [done, started] });
    await heading();
    expect(listButton().getAttribute('aria-label')).toBe(
      'Plan list: Main, steps done in other lists',
    );
    await showList('Bugs, 1 in progress, 1 done since you looked');
    expect(client.markDoneStepsSeen).not.toHaveBeenCalled();
    await waitFor(
      () => {
        expect(client.markDoneStepsSeen).toHaveBeenCalledExactlyOnceWith(1, [20]);
      },
      { timeout: 4_000 },
    );
  });

  it('sends the open steps of the shown list, not of the working list', async () => {
    client.sendSteps.mockResolvedValue({ queued: false });
    renderEditor({ ...withLists, sessions: [runningSession] });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Send open steps' }));
    expect(client.sendSteps).toHaveBeenLastCalledWith(1, [], 1);
    await showList('Bugs');
    await userEvent.click(screen.getByRole('button', { name: 'Send open steps' }));
    expect(client.sendSteps).toHaveBeenLastCalledWith(1, [], 2);
  });

  it('offers to send open steps only when the shown list has some', async () => {
    renderEditor({
      ...withLists,
      items: [listed(10, 1, 1, 'Reproduce', true), listed(20, 2, 1, 'Crash on save')],
      sessions: [runningSession],
    });
    await heading();
    expect(screen.queryByRole('button', { name: 'Send open steps' })).toBeNull();
    await showList('Bugs');
    expect(screen.getByRole('button', { name: 'Send open steps' })).not.toBeNull();
  });

  it('puts one list menu right after the Plan title instead of list tabs', async () => {
    renderEditor(withLists);
    await heading();
    const bar = planTitleBar();
    expect(bar.querySelector('[role="tablist"]')).toBeNull();
    expect(bar.querySelector('.pane-name')?.nextElementSibling?.contains(listButton())).toBe(true);
    expect(listButton().textContent).toBe('Main');
  });

  it('keeps the same list menu in the Plan title bar on a phone, with no list strip', async () => {
    emulateScreenWidth(390);
    renderEditor(withLists);
    await heading();
    expect(planPane().querySelector('.plan-lists-strip')).toBeNull();
    await showList('Bugs');
    expect(stepTexts()).toEqual(['Done: Crash on save']);
  });

  it('adds a step to the list shown', async () => {
    renderEditor(withLists);
    await heading();
    await showList('Bugs');
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Freeze{Enter}');
    expect(client.addItem).toHaveBeenCalledWith(1, 'Freeze', [], expect.any(String), 2);
  });

  it('makes a list the working one from its row in the list menu', async () => {
    renderEditor(withLists);
    await heading();
    await userEvent.click(listButton());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make Bugs the working list' }));
    expect(client.updatePlanList).toHaveBeenCalledWith(1, 2, { working: true });
  });

  it('moves a step to another list', async () => {
    renderEditor(withLists);
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'More actions for step Patch' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Bugs' }));
    expect(client.moveItemToList).toHaveBeenCalledWith(1, 11, 2);
  });

  it('offers Send open steps from the open steps of the working list only', async () => {
    renderEditor({
      ...withLists,
      items: [listed(10, 1, 1, 'Reproduce', true), listed(20, 2, 1, 'Crash on save')],
    });
    await heading();
    expect(screen.queryByRole('button', { name: 'Send open steps' })).toBeNull();
  });

  it('links step numbers of the session to the working list and shows it to follow one', async () => {
    renderEditor({ ...withLists, sessions: [runningSession] });
    await screen.findByTestId('terminal-view');
    await showList('Bugs');
    const references = terminalReferences.current;
    if (references === null) throw new Error('the terminal got no references');
    expect(references.exists({ kind: 'step', number: 2 })).toBe(true);
    act(() => {
      references.follow({ kind: 'step', number: 2 });
    });
    expect(stepTexts()).toEqual(['Done: Reproduce', 'Done: Patch']);
  });

  it('links a step of the list a reference names and shows that list to follow it', async () => {
    renderEditor({ ...withLists, sessions: [runningSession] });
    await screen.findByTestId('terminal-view');
    const references = terminalReferences.current;
    if (references === null) throw new Error('the terminal got no references');
    expect(references.exists({ kind: 'step', number: 1, list: 'bugs' })).toBe(true);
    expect(references.exists({ kind: 'step', number: 2, list: 'Bugs' })).toBe(false);
    expect(references.exists({ kind: 'step', number: 1, list: 'Ideas' })).toBe(false);
    act(() => {
      references.follow({ kind: 'step', number: 1, list: 'Bugs' });
    });
    expect(stepTexts()).toEqual(['Done: Crash on save']);
  });

  it('describes a step the session names, in its own list, with its text and state', async () => {
    renderEditor({ ...withLists, sessions: [runningSession] });
    await screen.findByTestId('terminal-view');
    const references = terminalReferences.current;
    if (references?.describe === undefined) throw new Error('the terminal cannot describe steps');
    expect(references.describe({ kind: 'step', number: 1 })).toEqual({
      heading: 'Step 1',
      text: 'Reproduce',
      state: 'done',
    });
    expect(references.describe({ kind: 'step', number: 2 })).toEqual({
      heading: 'Step 2',
      text: 'Patch',
      state: 'open',
    });
    expect(references.describe({ kind: 'step', number: 1, list: 'bugs' })).toEqual({
      heading: 'Step 1 of list Bugs',
      text: 'Crash on save',
      state: 'open',
    });
    expect(references.describe({ kind: 'step', number: 9 })).toBeNull();
  });

  it('shows the name of a single list on the list menu, which offers New list', async () => {
    client.addPlanList.mockResolvedValue({ ...view, ...withLists });
    renderEditor();
    await heading();
    expect(listButton().getAttribute('aria-label')).toBe('Plan list: Main');
    await userEvent.click(listButton());
    await userEvent.click(screen.getByRole('menuitem', { name: 'New list' }));
    await userEvent.type(
      within(planTitleBar()).getByRole('textbox', { name: 'New list name' }),
      'Bugs{Enter}',
    );
    expect(client.addPlanList).toHaveBeenCalledWith(1, 'Bugs');
  });

  it('says the step cannot come back when its list was deleted before Undo', async () => {
    client.deleteItem.mockResolvedValue({ ...view, ...withLists, sessionNotice: 'none' });
    renderEditor(withLists);
    await heading();
    await showList('Bugs');
    await chooseStepAction('Crash on save', 'Delete step Crash on save');
    const undo = await screen.findByRole('button', { name: 'Undo delete' });
    client.getCard.mockResolvedValue({ ...view, lists: withLists.lists.slice(0, 1), items: [] });
    await act(async () => {
      liveRefresh();
      await Promise.resolve();
    });
    await userEvent.click(undo);
    expect(client.restoreItem).not.toHaveBeenCalled();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Its list was deleted, so the step cannot be brought back',
    );
  });

  it('says the step cannot come back when the board no longer has it', async () => {
    client.deleteItem.mockResolvedValue({ ...view, ...withLists, sessionNotice: 'none' });
    client.restoreItem.mockRejectedValue(
      Object.assign(new Error('Card 1 has no step 20'), { status: 404 }),
    );
    renderEditor(withLists);
    await heading();
    await showList('Bugs');
    await chooseStepAction('Crash on save', 'Delete step Crash on save');
    await userEvent.click(await screen.findByRole('button', { name: 'Undo delete' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The step can no longer be brought back',
    );
  });
});

describe('CardEditor step search', () => {
  const searchedStep = (
    id: number,
    listId: number,
    position: number,
    text: string,
    done = false,
    substeps: unknown[] = [],
  ) => ({
    id,
    cardId: 1,
    listId,
    position,
    text,
    done,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    substeps,
    attachments: [],
  });
  const searchedSubstep = (id: number, position: number, text: string) => ({
    id,
    stepId: 11,
    position,
    text,
    done: false,
    doneAt: null,
    doneBy: null,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  });
  const searchedCard = {
    lists: [
      { id: 1, cardId: 1, name: 'Main', position: 1, working: true },
      { id: 2, cardId: 1, name: 'Bugs', position: 2, working: false },
    ],
    items: [
      searchedStep(10, 1, 1, 'Reproduce the crash', true),
      searchedStep(11, 1, 2, 'Patch', false, [searchedSubstep(30, 1, 'Crash test')]),
      searchedStep(20, 2, 1, 'Plain bug'),
      searchedStep(21, 2, 2, 'Crash on save'),
    ],
  };

  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.listSessionCopies.mockResolvedValue({ copies: [] });
    client.getSessionProcess.mockResolvedValue({ state: 'running' });
    client.listCardFiles.mockResolvedValue([]);
    localStorage.clear();
  });

  const planPane = () => {
    const pane = document.querySelector<HTMLElement>('section.pane-card');
    if (pane === null) throw new Error('no plan pane');
    return pane;
  };
  const shownStepIds = () =>
    [...planPane().querySelectorAll('[data-step-id]')].map((row) =>
      row.getAttribute('data-step-id'),
    );
  const searchButton = () => screen.getByRole('button', { name: 'Search steps' });
  const searchField = () => screen.getByRole('searchbox', { name: 'Search steps' });
  const results = () => within(screen.getByRole('list', { name: 'Found steps' }));
  const openSearch = async () => {
    renderEditor(searchedCard);
    await heading();
    await userEvent.click(searchButton());
  };

  it('opens a search field from the plan header and keeps the list shown until something is typed', async () => {
    await openSearch();
    expect(document.activeElement).toBe(searchField());
    expect(shownStepIds()).toEqual(['10', '11']);
  });

  it('finds steps and sub-steps of every list, naming the list and marking the match', async () => {
    await openSearch();
    await userEvent.type(searchField(), 'crash');
    const rows = results().getAllByRole('button');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Main1Reproduce the crash',
      'Main2.1Crash test',
      'Bugs2Crash on save',
    ]);
    expect(rows[0]?.querySelector('mark')?.textContent).toBe('crash');
    expect(rows[0]?.closest('li')?.classList.contains('step-search-done')).toBe(true);
    expect(rows[2]?.closest('li')?.classList.contains('step-search-done')).toBe(false);
    expect(shownStepIds()).toEqual([]);
  });

  it('says when no step matches', async () => {
    await openSearch();
    await userEvent.type(searchField(), 'nothing like this');
    expect(within(planPane()).getByText('No steps match')).toBeTruthy();
  });

  it('closes on Escape and gives focus back to the search button', async () => {
    await openSearch();
    await userEvent.type(searchField(), 'crash{Escape}');
    expect(screen.queryByRole('searchbox', { name: 'Search steps' })).toBeNull();
    expect(document.activeElement).toBe(searchButton());
    expect(shownStepIds()).toEqual(['10', '11']);
  });

  it('opens with Ctrl+F while focus is in the plan pane', async () => {
    renderEditor(searchedCard);
    await heading();
    screen.getByRole('button', { name: 'More actions for step Patch' }).focus();
    await userEvent.keyboard('{Control>}f{/Control}');
    expect(document.activeElement).toBe(searchField());
  });

  it('shows the list of a chosen result and highlights its step', async () => {
    await openSearch();
    await userEvent.type(searchField(), 'save');
    await userEvent.click(
      results().getByRole('button', { name: 'Step 2 of list Bugs: Crash on save' }),
    );
    expect(screen.queryByRole('searchbox', { name: 'Search steps' })).toBeNull();
    expect(shownStepIds()).toEqual(['20', '21']);
    expect(
      planPane().querySelector('[data-step-id="21"]')?.querySelector('.reference-flash'),
    ).not.toBeNull();
  });

  it('moves through results with the arrow keys and follows one with Enter', async () => {
    await openSearch();
    await userEvent.type(searchField(), 'crash{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(document.activeElement?.textContent).toBe('Bugs2Crash on save');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(searchField());
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(
      planPane().querySelector('[data-step-id="21"]')?.querySelector('.reference-flash'),
    ).not.toBeNull();
  });
});
