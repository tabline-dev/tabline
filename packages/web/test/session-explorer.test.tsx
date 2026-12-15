import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, Project, SessionSummary } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';
import { expectSidePanelLook } from './side-panel-look.ts';

const client = vi.hoisted(() => ({
  createCardForSession: vi.fn(),
  resumeMachineSession: vi.fn(),
  listMachineSessions: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { SessionExplorer } = await import('../src/components/SessionExplorer.tsx');

const projects: readonly Project[] = [
  { id: 1, name: 'tracker', path: '/home/someone/Projects/tracker' },
  { id: 2, name: 'infra', path: '/srv/infra' },
];

const openCards: readonly CardSummary[] = [
  summaryOf(1, {
    title: 'Board',
    sessionState: 'working',
    lastActivityAt: '2026-12-01T11:00:00.000Z',
  }),
  summaryOf(2, {
    title: 'Relay',
    sessionState: 'asking',
    projectId: 2,
    lastActivityAt: '2026-12-01T10:00:00.000Z',
  }),
  summaryOf(3, {
    title: 'Web',
    sessionState: 'paused',
    cwd: '/home/someone/Projects/tracker/packages/web',
    icon: '🚀',
    lastActivityAt: '2026-12-01T09:00:00.000Z',
  }),
];

interface ExplorerOptions {
  readonly activeCardId?: number | null;
  readonly sessions?: readonly SessionSummary[];
}

function renderExplorer(options: ExplorerOptions = {}) {
  const handlers = {
    onActivate: vi.fn(),
    onOpenCard: vi.fn(),
    onCloseTab: vi.fn(),
    onHide: vi.fn(),
  };
  if (options.sessions !== undefined) localStorage.setItem('tracker.explorerAllSessions', 'on');
  const view = render(
    <SessionExplorer
      openCards={openCards}
      sessions={options.sessions ?? []}
      projects={projects}
      activeCardId={options.activeCardId === undefined ? 1 : options.activeCardId}
      userHome="/home/someone"
      spaceId={null}
      width={260}
      {...handlers}
    />,
  );
  return { ...handlers, view };
}

const tree = () => screen.getByRole('tree', { name: 'Sessions' });
const rowNames = () =>
  within(tree())
    .getAllByRole('treeitem')
    .map((row) => row.getAttribute('aria-label')?.split(',')[0]);
const row = (name: RegExp) => within(tree()).getByRole('treeitem', { name });

describe('SessionExplorer', () => {
  beforeEach(() => {
    localStorage.clear();
    client.createCardForSession.mockReset();
    client.resumeMachineSession.mockReset();
    client.listMachineSessions.mockReset();
    client.listMachineSessions.mockResolvedValue({ home: null, machine: [], complete: true });
  });

  it('shows the open sessions as a folder tree in a titled Explorer panel', () => {
    renderExplorer();
    const panel = screen.getByRole('complementary', { name: 'Explorer' });
    expect(within(panel).getByRole('heading', { name: 'Explorer' })).toBeDefined();
    expect(rowNames()).toEqual([
      '~/Projects/tracker',
      'Board',
      'packages/web',
      'Web',
      '/srv/infra',
      'Relay',
    ]);
  });

  it('shows only the open tabs until all sessions are asked for, then past ones as well', async () => {
    client.listMachineSessions.mockResolvedValue({
      home: '/home/someone',
      complete: true,
      machine: [
        {
          id: 'old',
          title: 'Last month',
          cwd: '/srv/infra',
          lastActivityAt: '2026-11-01T10:00:00.000Z',
        },
        {
          id: 'live',
          title: 'Twice',
          cwd: '/srv/infra',
          lastActivityAt: '2026-11-01T10:00:00.000Z',
        },
      ],
    });
    client.resumeMachineSession.mockResolvedValue({ cardId: 12 });
    const { onOpenCard } = renderExplorer({
      sessions: [sessionSummaryOf('live', { title: 'Live', projectPath: '/srv/infra' })],
    });
    const toggle = screen.getByRole('button', { name: 'Show all sessions' });
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(rowNames()).not.toContain('Live');
    expect(rowNames()).not.toContain('Last month');
    await userEvent.click(toggle);
    await vi.waitFor(() => {
      expect(rowNames()).toContain('Last month');
    });
    expect(rowNames()).toContain('Live');
    expect(rowNames()).not.toContain('Twice');
    expect(row(/^Last month/).getAttribute('aria-label')).toContain('not running');
    await userEvent.click(row(/^Last month/));
    await vi.waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.resumeMachineSession).toHaveBeenCalledWith('old');
  });

  it('draws itself as the shared side panel with a titled header, a filter and side panel rows', () => {
    renderExplorer({ activeCardId: 3 });
    const panel = screen.getByRole('complementary', { name: 'Explorer' });
    expectSidePanelLook(panel, 'Explorer');
    expect(within(panel).getAllByRole('searchbox')).toHaveLength(1);
  });

  it('marks each session with its state and its icon', () => {
    renderExplorer();
    expect(row(/^Board/).getAttribute('aria-label')).toMatch(/^Board, working, /);
    expect(row(/^Relay/).getAttribute('aria-label')).toMatch(/^Relay, needs you, /);
    expect(row(/^Web/).querySelector('.indicator-paused')).not.toBeNull();
    expect(row(/^Web/).textContent).toContain('🚀');
  });

  it('selects the session of the active tab', () => {
    renderExplorer({ activeCardId: 2 });
    expect(row(/^Relay/).getAttribute('aria-selected')).toBe('true');
    expect(row(/^Board/).getAttribute('aria-selected')).toBe('false');
    expect(tree().getAttribute('aria-activedescendant')).toBe(row(/^Relay/).id);
  });

  it('remembers a folder closed by a click', async () => {
    renderExplorer({ activeCardId: 1 });
    await userEvent.click(row(/^packages\/web/));
    expect(rowNames()).not.toContain('Web');
    expect(JSON.parse(localStorage.getItem('tracker.explorerCollapsed') ?? '[]')).toEqual([
      '/home/someone/Projects/tracker/packages/web',
    ]);
  });

  it('lets the folder holding the active session be closed by hand', async () => {
    renderExplorer({ activeCardId: 3 });
    await userEvent.click(row(/^packages\/web/));
    expect(rowNames()).toEqual([
      '~/Projects/tracker',
      'Board',
      'packages/web',
      '/srv/infra',
      'Relay',
    ]);
  });

  it('reveals the active session inside a collapsed folder, and again when another tab turns active', () => {
    localStorage.setItem(
      'tracker.explorerCollapsed',
      JSON.stringify(['/home/someone/Projects/tracker', '/srv/infra']),
    );
    const { view, ...handlers } = renderExplorer({ activeCardId: 3 });
    expect(rowNames()).toEqual([
      '~/Projects/tracker',
      'Board',
      'packages/web',
      'Web',
      '/srv/infra',
    ]);
    expect(row(/^Web/).getAttribute('aria-selected')).toBe('true');
    view.rerender(
      <SessionExplorer
        openCards={openCards}
        sessions={[]}
        projects={projects}
        activeCardId={2}
        userHome="/home/someone"
        spaceId={null}
        width={260}
        {...handlers}
      />,
    );
    expect(rowNames()).toContain('Relay');
    expect(row(/^Relay/).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps folders closed by hand closed across renders', () => {
    localStorage.setItem('tracker.explorerCollapsed', JSON.stringify(['/srv/infra']));
    renderExplorer();
    expect(rowNames()).toEqual([
      '~/Projects/tracker',
      'Board',
      'packages/web',
      'Web',
      '/srv/infra',
    ]);
  });

  it('activates the tab of a clicked session', async () => {
    const { onActivate } = renderExplorer();
    await userEvent.click(row(/^Relay/));
    expect(onActivate).toHaveBeenCalledWith(2);
  });

  it('opens a live session that has no tab, making a card for it when it has none', async () => {
    client.createCardForSession.mockResolvedValue({ card: { id: 9 } });
    const { onOpenCard } = renderExplorer({
      sessions: [
        sessionSummaryOf('carded', {
          cardId: 7,
          cardTitle: 'Elsewhere',
          projectPath: '/srv/infra',
        }),
        sessionSummaryOf('loose', { title: 'Loose', projectPath: '/srv/infra' }),
      ],
    });
    await userEvent.click(row(/^Elsewhere/));
    expect(onOpenCard).toHaveBeenCalledWith(7);
    await userEvent.click(row(/^Loose/));
    expect(client.createCardForSession).toHaveBeenCalledWith('loose');
    await vi.waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(9);
    });
  });

  it('closes the tab, not the session, from the hover × and with the middle button', async () => {
    const { onCloseTab, onActivate } = renderExplorer({
      sessions: [sessionSummaryOf('loose', { title: 'Loose', projectPath: '/srv/infra' })],
    });
    const cross = row(/^Relay/).querySelector('.tree-row-close');
    expect(cross).not.toBeNull();
    await userEvent.click(cross as Element);
    expect(onCloseTab).toHaveBeenCalledWith(2);
    expect(onActivate).not.toHaveBeenCalled();
    fireEvent(row(/^Board/), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(onCloseTab).toHaveBeenCalledWith(1);
    expect(row(/^Loose/).querySelector('.tree-row-close')).toBeNull();
  });

  it('keeps the × out of the accessibility tree and the tab order', () => {
    renderExplorer();
    const cross = row(/^Relay/).querySelector('.tree-row-close');
    expect(cross?.getAttribute('aria-hidden')).toBe('true');
    expect(cross?.getAttribute('tabindex')).toBe('-1');
    expect(within(tree()).queryAllByRole('button')).toEqual([]);
  });

  it('closes the tab of the cursor row with Delete, and not a loose session', async () => {
    const { onCloseTab } = renderExplorer({
      activeCardId: 1,
      sessions: [sessionSummaryOf('loose', { title: 'Loose', projectPath: '/srv/infra' })],
    });
    tree().focus();
    await userEvent.keyboard('{Delete}');
    expect(onCloseTab).toHaveBeenCalledWith(1);
    onCloseTab.mockClear();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Delete}');
    expect(onCloseTab).not.toHaveBeenCalled();
    await userEvent.click(row(/^Loose/));
    await userEvent.keyboard('{Delete}');
    expect(onCloseTab).not.toHaveBeenCalled();
  });

  it('says so when a click is ignored while another session is still opening', async () => {
    let finish: (value: unknown) => void = () => undefined;
    client.createCardForSession.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderExplorer({
      sessions: [
        sessionSummaryOf('one', { title: 'One', projectPath: '/srv/infra' }),
        sessionSummaryOf('two', { title: 'Two', projectPath: '/srv/infra' }),
      ],
    });
    await userEvent.click(row(/^One/));
    await userEvent.click(row(/^Two/));
    expect(client.createCardForSession).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toMatch(/still opening/i);
    finish({ card: { id: 9 } });
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  it('shows the failure of opening a session above the tree', async () => {
    client.createCardForSession.mockRejectedValue(new Error('no card'));
    renderExplorer({
      sessions: [sessionSummaryOf('one', { title: 'One', projectPath: '/srv/infra' })],
    });
    await userEvent.click(row(/^One/));
    expect((await screen.findByRole('alert')).textContent).toBe('no card');
  });

  it('moves with the arrows, closes and opens folders and opens a session with Enter', async () => {
    const { onActivate } = renderExplorer({ activeCardId: 1 });
    tree().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(tree().getAttribute('aria-activedescendant')).toBe(row(/^packages\/web/).id);
    await userEvent.keyboard('{ArrowLeft}');
    expect(rowNames()).not.toContain('Web');
    await userEvent.keyboard('{ArrowRight}');
    expect(rowNames()).toContain('Web');
    await userEvent.keyboard('{ArrowRight}{Enter}');
    expect(onActivate).toHaveBeenCalledWith(3);
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(tree().getAttribute('aria-activedescendant')).toBe(row(/^~\/Projects\/tracker/).id);
  });

  it('filters the sessions by title and by folder', async () => {
    renderExplorer();
    const filter = screen.getByRole('searchbox', { name: 'Filter sessions' });
    await userEvent.type(filter, 'rel');
    expect(rowNames()).toEqual(['/srv/infra', 'Relay']);
    await userEvent.clear(filter);
    await userEvent.type(filter, 'packages');
    expect(rowNames()).toEqual(['~/Projects/tracker/packages/web', 'Web']);
    await userEvent.clear(filter);
    await userEvent.type(filter, 'nothing like it');
    expect(screen.getByText('No matching sessions')).toBeDefined();
  });

  it('collapses every folder with Collapse all, the one holding the active session too', async () => {
    renderExplorer({ activeCardId: 3 });
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(rowNames()).toEqual(['~/Projects/tracker', '/srv/infra']);
  });

  it('turns Collapse all into Expand all once every folder is collapsed, and expands them all from it', async () => {
    renderExplorer({ activeCardId: 3 });
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByRole('button', { name: 'Collapse all' })).toBeNull();
    const expand = screen.getByRole('button', { name: 'Expand all' });
    expect(expand.title).toBe('Expand all');
    await userEvent.click(expand);
    expect(rowNames()).toEqual([
      '~/Projects/tracker',
      'Board',
      'packages/web',
      'Web',
      '/srv/infra',
      'Relay',
    ]);
    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Expand all' })).toBeNull();
  });

  it('offers Collapse all again as soon as one folder is opened by hand', async () => {
    renderExplorer({ activeCardId: 3 });
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    await userEvent.click(row(/^\/srv\/infra/));
    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeDefined();
  });

  it('hides itself from its header', async () => {
    const { onHide } = renderExplorer();
    await userEvent.click(screen.getByRole('button', { name: 'Hide the Explorer' }));
    expect(onHide).toHaveBeenCalledOnce();
  });

  it('says when there are no sessions to show', () => {
    render(
      <SessionExplorer
        openCards={[]}
        sessions={[]}
        projects={projects}
        activeCardId={null}
        userHome={null}
        spaceId={null}
        width={260}
        onActivate={vi.fn()}
        onOpenCard={vi.fn()}
        onCloseTab={vi.fn()}
        onHide={vi.fn()}
      />,
    );
    expect(screen.getByText('No open tabs')).toBeDefined();
  });
});
