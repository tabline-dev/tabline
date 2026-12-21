import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  MachineSession,
  MachineSessionList,
  Project,
  SessionSummary,
  Space,
} from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseFolder, emptyListingAt } from './folder-choice.ts';
import { emulateScreenWidth } from './screen-width.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const client = vi.hoisted(() => ({
  createCardForSession: vi.fn(),
  addProject: vi.fn(),
  createCard: vi.fn(),
  updateCard: vi.fn(),
  startSession: vi.fn(),
  getLaunchStages: vi.fn(),
  deleteEmptyCard: vi.fn(),
  listMachineSessions: vi.fn(),
  resumeMachineSession: vi.fn(),
  getLaunchProfiles: vi.fn(),
  getTelegramStatus: vi.fn(),
  listFolders: vi.fn(),
  listRecentFolders: vi.fn(),
  createFolder: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { SessionPicker } = await import('../src/components/SessionPicker.tsx');
const { cardLaunchOf, forgetCardLaunches } = await import('../src/workbench/card-launches.ts');

const sessions: SessionSummary[] = [
  sessionSummaryOf('loose', {
    state: 'asking',
    lastMessage: 'May I delete the cache?\nIt is 2 GB',
    projectName: 'infra',
    lastActivityAt: '2026-12-02T11:55:00.000Z',
  }),
  sessionSummaryOf('in-tab', { cardId: 1, cardTitle: 'Open already', state: 'working' }),
  sessionSummaryOf('hidden-card', {
    cardId: 2,
    cardTitle: 'Rate limiter',
    projectName: 'api',
    lastActivityAt: '2026-12-02T09:00:00.000Z',
  }),
  sessionSummaryOf('silent', { projectName: 'web', lastActivityAt: '2026-11-30T12:00:00.000Z' }),
  sessionSummaryOf('named', {
    projectName: 'tracker',
    projectPath: '/home/someone/Projects/tracker',
    title: 'Трекер для агент-сессий',
    lastMessage: 'Shall I push?',
    lastActivityAt: '2026-11-29T12:00:00.000Z',
  }),
];

interface PickerOptions {
  readonly sessions?: readonly SessionSummary[] | null;
  readonly openCardIds?: readonly number[];
  readonly highlightedSessionId?: string | null;
  readonly failure?: string | null;
  readonly projects?: readonly Project[] | null;
  readonly space?: Space | null;
  readonly defaultFolder?: string;
  readonly userHome?: string | null;
}

const workSpace: Space = {
  id: 4,
  name: 'Work',
  folders: ['/work/beta', '/srv'],
  createdAt: '2026-12-01T10:00:00.000Z',
};

const knownProjects: readonly Project[] = [
  { id: 1, name: 'alpha', path: '/work/alpha' },
  { id: 2, name: 'beta', path: '/work/beta' },
];

function renderPicker(options: PickerOptions = {}) {
  const onOpenCard = vi.fn();
  const onClose = vi.fn();
  const { unmount } = render(
    <SessionPicker
      sessions={options.sessions === undefined ? sessions : options.sessions}
      openCardIds={options.openCardIds ?? [1]}
      highlightedSessionId={options.highlightedSessionId ?? null}
      failure={options.failure ?? null}
      projects={options.projects === undefined ? knownProjects : options.projects}
      space={options.space ?? null}
      defaultFolder={options.defaultFolder ?? '/work/beta'}
      userHome={options.userHome ?? null}
      onOpenCard={onOpenCard}
      onClose={onClose}
    />,
  );
  return { onOpenCard, onClose, unmount };
}

const input = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Find a session' });
const tree = () => screen.getByRole('tree', { name: 'Sessions' });
const rowNames = () =>
  screen.getAllByRole('treeitem').map((row) => {
    const level = Number(row.getAttribute('aria-level'));
    const mark = row.hasAttribute('aria-expanded')
      ? `${row.getAttribute('aria-expanded') === 'true' ? 'v' : '>'} `
      : '';
    return `${'  '.repeat(level - 1)}${mark}${row.getAttribute('aria-label') ?? ''}`;
  });
const activeRow = () => {
  const id = input().getAttribute('aria-activedescendant');
  return id === null ? null : document.getElementById(id);
};
const allSessionsBox = () => {
  const toggle = screen.getByRole('button', { name: 'All sessions on this machine' });
  return Object.assign(toggle, {
    get checked() {
      return toggle.getAttribute('aria-pressed') === 'true';
    },
  });
};

const historicId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function machineList(machine: readonly MachineSession[], complete = true): MachineSessionList {
  return { sessions: [], machine, complete, home: '/home/someone' };
}

const historic: MachineSession = {
  id: historicId,
  title: 'Old parser work',
  cwd: '/home/someone/Projects/parser',
  lastActivityAt: '2026-11-20T12:00:00.000Z',
  live: false,
  cardId: null,
};

describe('SessionPicker', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens as a dialog with a focused search field', () => {
    renderPicker();
    expect(screen.getByRole('dialog', { name: 'Add a session' })).toBeDefined();
    expect(document.activeElement).toBe(input());
  });

  it('shows the live sessions not in a tab as a folder tree with titles and times, without states', () => {
    renderPicker();
    expect(rowNames()).toEqual([
      'v /home/someone/Projects/tracker, 1 session',
      '  Трекер для агент-сессий, 3 d ago',
      'v /work, 3 sessions',
      '  v api, 1 session',
      '    Rate limiter, 3 h ago',
      '  v infra, 1 session',
      '    May I delete the cache?, 5 min ago',
      '  v web, 1 session',
      '    New session, 2 d ago',
    ]);
    expect(document.querySelector('.session-indicator')).toBeNull();
    expect(screen.queryByText(/needs you|working|idle/i)).toBeNull();
  });

  it('shows the home folder as ~ without all sessions on this machine', () => {
    renderPicker({ userHome: '/home/someone' });
    expect(rowNames()[0]).toBe('v ~/Projects/tracker, 1 session');
  });

  it('places a live session under the folder it started in', () => {
    renderPicker({
      sessions: [
        sessionSummaryOf('sub', {
          title: 'In web',
          projectPath: '/work/app',
          cwd: '/work/app/web',
        }),
        sessionSummaryOf('root', { title: 'At root', projectPath: '/work/app' }),
      ],
    });
    expect(rowNames()).toEqual([
      'v /work/app, 2 sessions',
      '  At root, 1 d ago',
      '  v web, 1 session',
      '    In web, 1 d ago',
    ]);
  });

  it('marks a paused session with the pause icon', () => {
    renderPicker({
      sessions: [sessionSummaryOf('held', { state: 'paused', title: 'Held', projectPath: '/w' })],
    });
    const row = screen.getByRole('treeitem', { name: /Held/ });
    expect(row.querySelector('.indicator-paused')).not.toBeNull();
    expect(row.getAttribute('aria-label')).toBe('Held, paused, 1 d ago');
  });

  it('shows the icon of a session before its title, keeping the title as its name', () => {
    renderPicker({
      sessions: [sessionSummaryOf('iconic', { title: 'Iconic', projectPath: '/w', icon: '🧪' })],
    });
    const row = screen.getByRole('treeitem', { name: /Iconic/ });
    const icon = row.querySelector('.picker-title > .session-icon:first-child');
    expect(icon?.textContent).toBe('🧪');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(row.getAttribute('aria-label')).toBe('Iconic, 1 d ago');
  });

  it('starts folders closed from 30 sessions on, keeping the way to the highlighted session open', () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      sessionSummaryOf(`s${String(index)}`, {
        title: `Task ${String(index)}`,
        projectPath: `/work/${index < 15 ? 'app' : 'api'}`,
      }),
    );
    renderPicker({ sessions: many, highlightedSessionId: 's3' });
    expect(rowNames().slice(0, 4)).toEqual([
      'v /work, 30 sessions',
      '  > api, 15 sessions',
      '  v app, 15 sessions',
      '    Task 0, 1 d ago',
    ]);
    expect(activeRow()?.getAttribute('aria-label')).toBe('Task 3, 1 d ago');
  });

  it('gives the tree its roles, levels and open states', () => {
    renderPicker();
    expect(input().getAttribute('aria-controls')).toBe(tree().id);
    const folder = screen.getByRole('treeitem', { name: '/work, 3 sessions' });
    expect(folder.getAttribute('aria-level')).toBe('1');
    expect(folder.getAttribute('aria-expanded')).toBe('true');
    const session = screen.getByRole('treeitem', { name: /Rate limiter/ });
    expect(session.getAttribute('aria-level')).toBe('3');
    expect(session.hasAttribute('aria-expanded')).toBe(false);
  });

  it('filters the tree by title and folder, keeping the folders of the matches', async () => {
    renderPicker();
    await userEvent.type(input(), 'limiter');
    expect(rowNames()).toEqual(['v /work/api, 1 session', '  Rate limiter, 3 h ago']);
    await userEvent.clear(input());
    await userEvent.type(input(), 'агент');
    expect(rowNames()).toEqual([
      'v /home/someone/Projects/tracker, 1 session',
      '  Трекер для агент-сессий, 3 d ago',
    ]);
  });

  it('says so when no session matches the search', async () => {
    renderPicker();
    await userEvent.type(input(), 'zzz');
    expect(screen.queryByRole('treeitem')).toBeNull();
    expect(screen.getByText('No matching sessions')).toBeDefined();
  });

  it('opens the card of a session that has one', async () => {
    const { onOpenCard } = renderPicker();
    await userEvent.click(screen.getByRole('treeitem', { name: /Rate limiter/ }));
    expect(onOpenCard).toHaveBeenCalledWith(2);
    expect(client.createCardForSession).not.toHaveBeenCalled();
  });

  it('creates a card for a session without one and opens it', async () => {
    client.createCardForSession.mockResolvedValue({ card: { id: 9 } });
    const { onOpenCard } = renderPicker();
    await userEvent.type(input(), 'cache{Enter}');
    expect(client.createCardForSession).toHaveBeenCalledWith('loose');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(9);
    });
  });

  it('shows why a card could not be made for a session', async () => {
    client.createCardForSession.mockRejectedValue(new Error('Session is gone'));
    const { onOpenCard } = renderPicker();
    await userEvent.click(screen.getByRole('treeitem', { name: /May I delete/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Session is gone');
    expect(onOpenCard).not.toHaveBeenCalled();
  });

  it('starts on the highlighted session and moves with the arrow keys', async () => {
    renderPicker({ highlightedSessionId: 'silent' });
    expect(activeRow()?.getAttribute('aria-label')).toBe('New session, 2 d ago');
    await userEvent.keyboard('{ArrowUp}');
    expect(activeRow()?.getAttribute('aria-label')).toBe('web, 1 session');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(activeRow()?.getAttribute('aria-label')).toBe('New session, 2 d ago');
  });

  it('starts on the first session when none is highlighted', () => {
    renderPicker();
    expect(activeRow()?.getAttribute('aria-label')).toBe('Трекер для агент-сессий, 3 d ago');
  });

  it('closes and opens folders with Left and Right, and climbs to the parent with Left', async () => {
    renderPicker({ highlightedSessionId: 'hidden-card' });
    await userEvent.keyboard('{ArrowLeft}');
    expect(activeRow()?.getAttribute('aria-label')).toBe('api, 1 session');
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.queryByRole('treeitem', { name: /Rate limiter/ })).toBeNull();
    expect(activeRow()?.getAttribute('aria-expanded')).toBe('false');
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(activeRow()?.getAttribute('aria-label')).toBe('Rate limiter, 3 h ago');
  });

  it('toggles a folder with Enter and with a click', async () => {
    renderPicker({ highlightedSessionId: 'hidden-card' });
    await userEvent.keyboard('{ArrowUp}{Enter}');
    expect(screen.queryByRole('treeitem', { name: /Rate limiter/ })).toBeNull();
    await userEvent.click(screen.getByRole('treeitem', { name: 'api, 1 session' }));
    expect(screen.getByRole('treeitem', { name: /Rate limiter/ })).toBeDefined();
  });

  it('leaves Left and Right to the search field while it holds text', async () => {
    renderPicker({ highlightedSessionId: 'hidden-card' });
    await userEvent.type(input(), 'rate{ArrowLeft}');
    expect(activeRow()?.getAttribute('aria-label')).toBe('Rate limiter, 3 h ago');
  });

  it('takes every key in the tree itself', async () => {
    renderPicker({ highlightedSessionId: 'hidden-card' });
    tree().focus();
    expect(tree().getAttribute('aria-activedescendant')).toBe(activeRow()?.id);
    await userEvent.keyboard('{Home}');
    expect(activeRow()?.getAttribute('aria-label')).toBe(
      '/home/someone/Projects/tracker, 1 session',
    );
    await userEvent.keyboard('{End}');
    expect(activeRow()?.getAttribute('aria-label')).toBe('New session, 2 d ago');
  });

  it('says how to start a session when no other session is live', () => {
    renderPicker({ sessions: [sessionSummaryOf('in-tab', { cardId: 1 })] });
    expect(screen.queryByRole('treeitem')).toBeNull();
    expect(screen.getByText(/No other live sessions\./).textContent).toBe(
      'No other live sessions. Start one with tabline run in a project, or open a card with Ctrl+K.',
    );
  });

  it('says it is loading until the sessions arrive', () => {
    renderPicker({ sessions: null });
    expect(screen.getByText('Loading…')).toBeDefined();
  });

  it('says why the sessions could not be loaded instead of loading forever', () => {
    renderPicker({ sessions: null, failure: 'The server answered 500' });
    expect(screen.getByRole('alert').textContent).toBe(
      'Could not load the sessions: The server answered 500',
    );
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('closes on Escape', async () => {
    const { onClose } = renderPicker();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('SessionPicker with all sessions on this machine', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts unchecked and reads nothing from the machine', () => {
    renderPicker();
    expect(allSessionsBox().checked).toBe(false);
    expect(client.listMachineSessions).not.toHaveBeenCalled();
  });

  it('adds the recorded sessions of the machine, remembering the choice', async () => {
    client.listMachineSessions.mockResolvedValue(machineList([historic]));
    renderPicker({ sessions: [] });
    await userEvent.click(allSessionsBox());
    expect(localStorage.getItem('tracker.allSessions')).toBe('on');
    expect(
      await screen.findByRole('treeitem', { name: 'Old parser work, not running, 12 d ago' }),
    ).toBeDefined();
    expect(rowNames()[0]).toBe('v ~/Projects/parser, 1 session');
  });

  it('reads only the sessions of the chosen space from the machine', async () => {
    client.listMachineSessions.mockResolvedValue(machineList([historic]));
    renderPicker({ sessions: [], space: workSpace });
    await userEvent.click(allSessionsBox());
    await screen.findByRole('treeitem', { name: 'Old parser work, not running, 12 d ago' });
    expect(client.listMachineSessions).toHaveBeenCalledWith(4);
  });

  it('reads the machine again once when the first answer was partial', async () => {
    vi.useRealTimers();
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions
      .mockResolvedValueOnce(machineList([], false))
      .mockResolvedValueOnce(machineList([historic], false));
    renderPicker({ sessions: [] });
    expect(
      await screen.findByRole('treeitem', { name: /Old parser work/ }, { timeout: 3000 }),
    ).toBeDefined();
    expect(client.listMachineSessions).toHaveBeenCalledTimes(2);
  });

  it('searches the folders as shown, without the home folder in front', async () => {
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions.mockResolvedValue(machineList([historic]));
    renderPicker({ sessions: [] });
    await screen.findByRole('treeitem', { name: /Old parser work/ });
    await userEvent.type(input(), 'someone');
    expect(screen.queryByRole('treeitem')).toBeNull();
    await userEvent.clear(input());
    await userEvent.type(input(), 'projects/parser');
    expect(rowNames()).toEqual([
      'v ~/Projects/parser, 1 session',
      '  Old parser work, not running, 12 d ago',
    ]);
  });

  it('hides the recorded sessions again when unchecked', async () => {
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions.mockResolvedValue(machineList([historic]));
    renderPicker({ sessions: [] });
    await screen.findByRole('treeitem', { name: /Old parser work/ });
    await userEvent.click(allSessionsBox());
    expect(screen.queryByRole('treeitem', { name: /Old parser work/ })).toBeNull();
    expect(localStorage.getItem('tracker.allSessions')).toBe('off');
  });

  it('resumes a recorded session into a card and opens it', async () => {
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions.mockResolvedValue(machineList([historic]));
    client.resumeMachineSession.mockResolvedValue({
      cardId: 14,
      target: 'tabline-0a1b2c3d',
      sessionId: historicId,
    });
    const { onOpenCard } = renderPicker({ sessions: [] });
    await userEvent.click(await screen.findByRole('treeitem', { name: /Old parser work/ }));
    expect(client.resumeMachineSession).toHaveBeenCalledWith(historicId);
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(14);
    });
    expect(client.createCardForSession).not.toHaveBeenCalled();
  });

  it('shows why a recorded session could not be resumed', async () => {
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions.mockResolvedValue(machineList([historic]));
    client.resumeMachineSession.mockRejectedValue(new Error('Folder /gone does not exist'));
    const { onOpenCard } = renderPicker({ sessions: [] });
    await userEvent.click(await screen.findByRole('treeitem', { name: /Old parser work/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Folder /gone does not exist');
    expect(onOpenCard).not.toHaveBeenCalled();
  });

  it('says why the machine sessions could not be read', async () => {
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions.mockRejectedValue(new Error('The server answered 500'));
    renderPicker();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not read the sessions on this machine: The server answered 500',
    );
  });

  it('says the machine has no recorded sessions when there are none at all', async () => {
    localStorage.setItem('tracker.allSessions', 'on');
    client.listMachineSessions.mockResolvedValue(machineList([]));
    renderPicker({ sessions: [] });
    expect(await screen.findByText('No sessions recorded on this machine.')).toBeDefined();
  });
});

const readyTelegram = {
  state: 'signed-in',
  enabled: true,
  prerequisites: { plugin: true, bun: true },
};

describe('SessionPicker new session form', () => {
  beforeEach(() => {
    localStorage.clear();
    for (const mock of Object.values(client)) mock.mockReset();
    client.createCard.mockResolvedValue({ card: { id: 12 } });
    client.updateCard.mockResolvedValue({ card: { id: 12 } });
    client.startSession.mockResolvedValue({ target: 'tabline-12' });
    client.getLaunchStages.mockResolvedValue({ stages: [] });
    client.getLaunchProfiles.mockResolvedValue({ profiles: [] });
    client.getTelegramStatus.mockResolvedValue(readyTelegram);
    client.listFolders.mockImplementation(emptyListingAt);
    client.listRecentFolders.mockResolvedValue([]);
    forgetCardLaunches();
  });

  const folder = () => screen.getByRole('button', { name: /^Folder:/ });
  const suggestedFolders = async () => {
    await userEvent.click(folder());
    const group = await screen.findByRole('group', { name: 'Suggested folders' });
    return within(group)
      .getAllByRole('treeitem')
      .map((row) => row.textContent);
  };
  const name = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Session name' });
  const start = () => screen.getByRole('button', { name: 'Start' });
  const openForm = () => userEvent.click(screen.getByRole('button', { name: 'New session' }));
  const claudeArguments = () =>
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Claude arguments' });

  it('offers New session above the search field, even with sessions listed', () => {
    renderPicker();
    const button = screen.getByRole('button', { name: 'New session' });
    expect(button.compareDocumentPosition(input())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('puts New session on top of the dialog body as its own tab, not inside it', () => {
    renderPicker();
    const button = screen.getByRole('button', { name: 'New session' });
    const body = input().closest('.picker-body');
    expect(button.closest('.picker-body')).toBeNull();
    expect(button.nextElementSibling).toBe(body);
  });

  it('asks for a folder, suggested from the projects, and a name, focusing the name', async () => {
    renderPicker();
    await openForm();
    expect(screen.queryByRole('combobox', { name: 'Find a session' })).toBeNull();
    expect(folder().textContent).toBe('/work/beta');
    expect(document.activeElement).toBe(name());
    expect(await suggestedFolders()).toEqual(['/work/alpha', '/work/beta']);
  });

  it('suggests only the folders of the chosen space', async () => {
    renderPicker({ space: workSpace });
    await openForm();
    expect(await suggestedFolders()).toEqual(['/work/beta', '/srv']);
  });

  it('says a folder outside the chosen space starts a session that will not show in it', async () => {
    renderPicker({ space: workSpace });
    await openForm();
    const note = 'This folder is outside Work, so the session will not show in this space.';
    expect(screen.queryByText(note)).toBeNull();
    await chooseFolder(folder(), '/srv/api');
    expect(screen.queryByText(note)).toBeNull();
    await chooseFolder(folder(), '/work/betamax');
    expect(screen.getByText(note)).toBeDefined();
  });

  const bot = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Telegram bot' });

  it('gives every new session a Telegram bot unless the checkbox is cleared, checked anew each time', async () => {
    const first = renderPicker();
    await openForm();
    expect(bot().checked).toBe(true);
    await userEvent.click(bot());
    await userEvent.type(name(), 'Quiet{Enter}');
    await waitFor(() => {
      expect(client.startSession).toHaveBeenCalledWith(12, null, [], null, false);
    });
    first.unmount();
    renderPicker();
    await openForm();
    expect(bot().checked).toBe(true);
  });

  it('says what is missing for a bot instead of offering one, without refusing it for later', async () => {
    client.getTelegramStatus.mockResolvedValue({ ...readyTelegram, state: 'signed-out' });
    renderPicker();
    await openForm();
    expect(await screen.findByText('Sign in to Telegram on the Remote tab first.')).toBeDefined();
    expect(bot().disabled).toBe(true);
    expect(bot().checked).toBe(false);
    await userEvent.type(name(), 'Fix{Enter}');
    await waitFor(() => {
      expect(client.startSession).toHaveBeenCalledWith(12, null, [], null, true);
    });
  });

  it('asks for a session name and a folder before starting', async () => {
    renderPicker({ defaultFolder: '' });
    await openForm();
    await userEvent.click(start());
    expect(screen.getByRole('alert').textContent).toBe('Name the session.');
    await userEvent.type(name(), 'Fix login');
    await userEvent.click(start());
    expect(screen.getByRole('alert').textContent).toBe('Choose a folder.');
    expect(client.createCard).not.toHaveBeenCalled();
  });

  it('starts a session on a new in-progress card in a known folder and opens its tab', async () => {
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), '  Fix login ');
    await userEvent.click(start());
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.addProject).not.toHaveBeenCalled();
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 2, title: 'Fix login' });
    expect(client.updateCard).toHaveBeenCalledWith(12, { status: 'in_progress' });
    expect(client.startSession).toHaveBeenCalledWith(12, null, [], null, true);
  });

  it('passes the Claude arguments, split like a shell, to the new session', async () => {
    const { onOpenCard } = renderPicker();
    await openForm();
    expect(claudeArguments().value).toBe('');
    await userEvent.type(name(), 'Plan it');
    await userEvent.type(
      claudeArguments(),
      `--model opus --append-system-prompt "Be brief" --name 'my app'`,
    );
    await userEvent.click(start());
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.startSession).toHaveBeenCalledWith(
      12,
      null,
      ['--model', 'opus', '--append-system-prompt', 'Be brief', '--name', 'my app'],
      null,
      true,
    );
  });

  it('says what is wrong with the Claude arguments and starts nothing until fixed', async () => {
    renderPicker();
    await openForm();
    await userEvent.type(name(), 'Broken');
    await userEvent.type(claudeArguments(), `--model 'opus`);
    expect(screen.getByText('Close the single quote')).toBeDefined();
    expect(claudeArguments().getAttribute('aria-invalid')).toBe('true');
    await userEvent.click(start());
    expect(client.createCard).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(claudeArguments());
    await userEvent.clear(claudeArguments());
    await userEvent.type(claudeArguments(), '--resume abc');
    expect(
      screen.getByText('The board resumes and continues sessions itself; remove --resume'),
    ).toBeDefined();
    await userEvent.clear(claudeArguments());
    await userEvent.type(claudeArguments(), '--model opus "fix the login bug"');
    expect(
      screen.getByText(
        'A first prompt belongs in the session, not its launch arguments; remove "fix the login bug"',
      ),
    ).toBeDefined();
    await userEvent.clear(claudeArguments());
    expect(claudeArguments().getAttribute('aria-invalid')).toBe('false');
  });

  it('tells to type the first prompt in the session, not among the arguments', async () => {
    renderPicker();
    await openForm();
    expect(claudeArguments().getAttribute('aria-describedby')).toBeTruthy();
    expect(
      screen.getByText(
        'Optional flags for claude; quotes group words. Type the first prompt in the session itself.',
      ),
    ).toBeDefined();
  });

  it('fills in the Claude arguments last used in the same folder', async () => {
    const first = renderPicker();
    await openForm();
    await userEvent.type(name(), 'First');
    await userEvent.type(claudeArguments(), '--model opus');
    await userEvent.click(start());
    await waitFor(() => {
      expect(first.onOpenCard).toHaveBeenCalledWith(12);
    });
    first.unmount();
    renderPicker();
    await openForm();
    expect(claudeArguments().value).toBe('--model opus');
    await chooseFolder(folder(), '/work/alpha');
    expect(claudeArguments().value).toBe('');
    await chooseFolder(folder(), '/work/beta/');
    expect(claudeArguments().value).toBe('--model opus');
  });

  it('keeps Claude arguments typed by hand when the folder changes', async () => {
    localStorage.setItem('tracker.claudeArgumentsByFolder', '{"/work/alpha":"--model sonnet"}');
    renderPicker();
    await openForm();
    await userEvent.type(claudeArguments(), '--verbose');
    await chooseFolder(folder(), '/work/alpha');
    expect(claudeArguments().value).toBe('--verbose');
  });

  const issueProfile = {
    id: 3,
    name: 'Issue',
    command: 'claude-issue',
    args: [],
    environment: [],
    sessionCount: 0,
  };
  const profileSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Profile' });

  it('offers no profile choice while the board has no launch profiles', async () => {
    renderPicker();
    await openForm();
    await waitFor(() => {
      expect(client.getLaunchProfiles).toHaveBeenCalled();
    });
    expect(screen.queryByRole('combobox', { name: 'Profile' })).toBeNull();
  });

  it('starts the session through the launch profile chosen, Default by default', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [issueProfile] });
    const { onOpenCard } = renderPicker();
    await openForm();
    await screen.findByRole('combobox', { name: 'Profile' });
    expect([...profileSelect().options].map((option) => option.text)).toEqual([
      'Default (claude)',
      'Issue',
    ]);
    expect(profileSelect().value).toBe('');
    await userEvent.selectOptions(profileSelect(), 'Issue');
    await userEvent.type(name(), 'Wrapped');
    await userEvent.click(start());
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.startSession).toHaveBeenCalledWith(12, null, [], 3, true);
  });

  it('fills in the launch profile last used in the same folder', async () => {
    client.getLaunchProfiles.mockResolvedValue({ profiles: [issueProfile] });
    const first = renderPicker();
    await openForm();
    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: 'Profile' }),
      'Issue',
    );
    await userEvent.type(name(), 'First');
    await userEvent.click(start());
    await waitFor(() => {
      expect(first.onOpenCard).toHaveBeenCalledWith(12);
    });
    first.unmount();
    renderPicker();
    await openForm();
    await screen.findByRole('combobox', { name: 'Profile' });
    expect(profileSelect().value).toBe('3');
    await chooseFolder(folder(), '/work/alpha');
    expect(profileSelect().value).toBe('');
  });

  it('adds a folder that is not a project yet before making the card', async () => {
    client.addProject.mockResolvedValue({ id: 7, name: 'gamma', path: '/work/gamma' });
    const { onOpenCard } = renderPicker();
    await openForm();
    await chooseFolder(folder(), '/work/gamma');
    await userEvent.type(name(), 'Spike{Enter}');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.addProject).toHaveBeenCalledWith('/work/gamma');
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 7, title: 'Spike' });
  });

  it('makes one card and one launch when Start is pressed twice', async () => {
    client.startSession.mockReturnValue(new Promise(() => undefined));
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), 'Twice');
    const button = start();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledOnce();
    });
    expect(client.createCard).toHaveBeenCalledOnce();
    expect(client.startSession).toHaveBeenCalledOnce();
  });

  it('opens the tab of the new card at once and leaves the launch running there', async () => {
    client.startSession.mockReturnValue(new Promise(() => undefined));
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), 'Long start');
    await userEvent.click(start());
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(cardLaunchOf(12)).toEqual({ kind: 'running', stages: [] });
  });

  it('shows Start busy while the card is made and keeps going after Back', async () => {
    let finishCard: (value: { card: { id: number } }) => void = () => undefined;
    client.createCard.mockReturnValue(
      new Promise((resolve) => {
        finishCard = resolve;
      }),
    );
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), 'Slow card');
    await userEvent.click(start());
    const busy = screen.getByRole('button', { name: 'Starting…' });
    expect(busy.hasAttribute('disabled')).toBe(true);
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(
      screen.getByText('Closing this keeps the session starting in the background.'),
    ).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(input()).toBeDefined();
    await act(async () => {
      finishCard({ card: { id: 12 } });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.startSession).toHaveBeenCalledWith(12, null, [], null, true);
  });

  it('keeps the card of a session that failed to start, for Retry in its tab', async () => {
    client.startSession.mockRejectedValueOnce(new Error('tmux is not installed'));
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), 'Retry');
    await userEvent.click(start());
    await waitFor(() => {
      expect(cardLaunchOf(12)).toEqual({
        kind: 'failed',
        stages: [],
        error: 'tmux is not installed',
      });
    });
    expect(onOpenCard).toHaveBeenCalledWith(12);
    expect(client.deleteEmptyCard).not.toHaveBeenCalled();
  });

  it('shows why a folder could not be added', async () => {
    client.addProject.mockRejectedValue(new Error('No such folder: /nowhere'));
    renderPicker();
    await openForm();
    await chooseFolder(folder(), '/nowhere');
    await userEvent.type(name(), 'Lost');
    await userEvent.click(start());
    expect((await screen.findByRole('alert')).textContent).toBe('No such folder: /nowhere');
    expect(client.createCard).not.toHaveBeenCalled();
  });

  it('goes back to the list on Escape and on Back without closing', async () => {
    const { onClose } = renderPicker();
    await openForm();
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input());
    await openForm();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(input()).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('SessionPicker on a phone', () => {
  it('has a Close button on a mid-width screen too, and none on a wide one', async () => {
    emulateScreenWidth(768);
    const { onClose } = renderPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('has no Close button on a wide screen', () => {
    emulateScreenWidth(1200);
    renderPicker();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('closes from the Close button of its full-screen sheet', async () => {
    emulateScreenWidth(390);
    const { onClose } = renderPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
