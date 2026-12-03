import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clockTime } from '../src/time.ts';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const client = vi.hoisted(() => ({ createCardForSession: vi.fn() }));

vi.mock('../src/api/client.ts', () => client);

const projects = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
  { id: 3, name: 'gamma', path: '/c' },
];

const cards = [
  summaryOf(1, {
    title: 'Pick a cache',
    sessionState: 'asking',
    lastMessage: 'Benchmarks are in.',
    askingMessage: 'Redis or memcached?',
    doneCount: 1,
    itemCount: 4,
  }),
  summaryOf(2, {
    title: 'Rate limiter',
    sessionState: 'working',
    projectId: 2,
    projectName: 'beta',
    lastActivityAt: '2026-12-02T11:55:00.000Z',
    doneCount: 2,
    itemCount: 3,
  }),
  summaryOf(3, { title: 'Idle one', status: 'in_progress' }),
  summaryOf(12, {
    title: 'Fix the flaky test',
    sessionState: 'done',
    lastMessage: 'The test passes 50 runs in a row.',
    lastActivityAt: '2026-12-02T11:50:00.000Z',
  }),
  summaryOf(11, {
    title: 'Held at the limit',
    sessionState: 'paused',
    projectId: 2,
    projectName: 'beta',
    pausedUntil: '2026-12-02T15:00:00.000Z',
  }),
  summaryOf(4, { title: 'Later', status: 'backlog' }),
  ...[5, 6, 7, 8, 9, 10].map((id) =>
    summaryOf(id, {
      title: `Shipped ${String(id)}`,
      status: 'done',
      sessionState: 'ended',
      lastActivityAt: `2026-12-01T1${String(id - 5)}:00:00.000Z`,
    }),
  ),
];

const { DashboardView } = await import('../src/components/DashboardView.tsx');

const sessions = [
  sessionSummaryOf('loose', {
    state: 'asking',
    projectId: 3,
    projectName: 'infra',
    lastMessage: 'May I delete the cache?\nIt is 2 GB',
    askingMessage: 'Claude needs your permission to use Bash',
  }),
  sessionSummaryOf('bound', { state: 'asking', cardId: 1, cardTitle: 'Pick a cache' }),
  sessionSummaryOf('busy', { state: 'working', projectName: 'infra' }),
  sessionSummaryOf('finished', {
    state: 'done',
    projectId: 3,
    projectName: 'infra',
    lastMessage: 'Cache cleared.',
  }),
];

const section = (name: string) => screen.getByRole('region', { name });

const usage = {
  fiveHour: { usedPercent: 82.4, resetsAt: '2026-12-02T15:00:00.000Z' },
  sevenDay: { usedPercent: 41, resetsAt: '2026-12-07T09:00:00.000Z' },
  observedAt: '2026-12-02T11:58:00.000Z',
};

function renderDashboard(
  overrides: {
    onOpenCard?: () => void;
    onShowProject?: () => void;
    usage?: typeof usage | null;
  } = {},
) {
  render(
    <DashboardView
      usage={overrides.usage === undefined ? usage : overrides.usage}
      cards={cards}
      sessions={sessions}
      projects={projects}
      onOpenCard={overrides.onOpenCard ?? vi.fn()}
      onShowProject={overrides.onShowProject ?? vi.fn()}
    />,
  );
}

describe('DashboardView', () => {
  beforeEach(() => {
    client.createCardForSession.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows its sections in order under one heading', () => {
    renderDashboard();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Needs you', 'Working now', 'Ready', 'Usage', 'Projects', 'Recently done']);
  });

  it('shows both usage windows as bars with their reset times', () => {
    renderDashboard();
    const bars = within(section('Usage')).getAllByRole('meter');
    expect(bars.map((bar) => bar.getAttribute('aria-label'))).toEqual([
      '5-hour window',
      '7-day window',
    ]);
    expect(bars.map((bar) => bar.getAttribute('value'))).toEqual(['82.4', '41']);
    expect(section('Usage').textContent).toContain('82%');
    expect(section('Usage').textContent).toContain(
      `resets at ${clockTime(usage.fiveHour.resetsAt)}`,
    );
    expect(section('Usage').textContent).not.toContain('as of');
  });

  it('shows usage older than ten minutes muted with when it was seen', () => {
    renderDashboard({ usage: { ...usage, observedAt: '2026-12-02T11:30:00.000Z' } });
    expect(section('Usage').textContent).toContain(
      `as of ${clockTime('2026-12-02T11:30:00.000Z')}`,
    );
    expect(section('Usage').querySelector('.usage-stale')).not.toBeNull();
  });

  it('says usage is unknown until a status line reports it', () => {
    renderDashboard({ usage: null });
    expect(section('Usage').textContent).toContain('No usage reported yet');
  });

  it('lists a paused card among the working ones with the pause icon and until when', () => {
    renderDashboard();
    const row = within(section('Working now'))
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes('Held at the limit'));
    expect(row?.querySelector('.indicator-paused')).not.toBeNull();
    expect(row?.textContent).toContain(`Paused until ${clockTime('2026-12-02T15:00:00.000Z')}`);
  });

  it('lists each card that needs you with its project and last message', () => {
    renderDashboard();
    const [row] = within(section('Needs you')).getAllByRole('listitem');
    if (row === undefined) throw new Error('No row in Needs you');
    expect(row.textContent).toContain('Pick a cache');
    expect(row.textContent).toContain('alpha');
    expect(row.textContent).toContain('Redis or memcached?');
    expect(row.textContent).not.toContain('Benchmarks are in.');
    expect(row.querySelector('.indicator-asking')).not.toBeNull();
  });

  it('opens a card that needs you from its Open button', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(section('Needs you')).getByRole('button', { name: 'Open Pick a cache' }),
    );
    expect(onOpenCard).toHaveBeenCalledWith(1);
  });

  it('lists the waiting sessions without a card after the cards that need you', () => {
    renderDashboard();
    const rows = within(section('Needs you')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const row = rows[1];
    expect(row?.textContent).toContain('May I delete the cache?');
    expect(row?.textContent).toContain('infra');
    expect(row?.textContent).toContain('Claude needs your permission to use Bash');
    expect(row?.querySelector('.indicator-asking')).not.toBeNull();
  });

  it('makes a card for a waiting session without one and opens it from its Open button', async () => {
    client.createCardForSession.mockResolvedValue({ card: { id: 12 } });
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(section('Needs you')).getByRole('button', { name: 'Open May I delete the cache?' }),
    );
    expect(client.createCardForSession).toHaveBeenCalledWith('loose');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
  });

  it('lists the cards whose session finished its turn under Ready with a check and the last message', () => {
    renderDashboard();
    const [row] = within(section('Ready')).getAllByRole('listitem');
    if (row === undefined) throw new Error('No row in Ready');
    expect(row.textContent).toContain('Fix the flaky test');
    expect(row.textContent).toContain('alpha');
    expect(row.textContent).toContain('10 min ago');
    expect(row.textContent).toContain('The test passes 50 runs in a row.');
    expect(row.querySelector('.indicator-ready')).not.toBeNull();
  });

  it('lists a finished session without a card under Ready, not under Needs you', () => {
    renderDashboard();
    const rows = within(section('Ready')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[1]?.textContent).toContain('Cache cleared.');
    expect(rows[1]?.querySelector('.indicator-ready')).not.toBeNull();
    expect(section('Needs you').textContent).not.toContain('Cache cleared.');
  });

  it('opens a ready card from its Open button', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(section('Ready')).getByRole('button', { name: 'Open Fix the flaky test' }),
    );
    expect(onOpenCard).toHaveBeenCalledWith(12);
  });

  it('lists each working card with its project and the time since its last activity', () => {
    renderDashboard();
    const [row] = within(section('Working now')).getAllByRole('listitem');
    if (row === undefined) throw new Error('No row in Working now');
    expect(row.textContent).toContain('Rate limiter');
    expect(row.textContent).toContain('beta');
    expect(row.textContent).toContain('5 min ago');
    expect(row.querySelector('.indicator-spinner')).not.toBeNull();
  });

  it('opens a working card by its title', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(section('Working now')).getByRole('button', { name: 'Rate limiter' }),
    );
    expect(onOpenCard).toHaveBeenCalledWith(2);
  });

  it('shows a tile per project with its counts per group, waiting sessions without a card and its plan progress', () => {
    renderDashboard();
    const tiles = within(section('Projects')).getAllByRole('button');
    expect(tiles.map((tile) => tile.querySelector('.project-tile-name')?.textContent)).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    const alpha = tiles[0]?.textContent ?? '';
    expect(alpha).toContain('1 need you');
    expect(alpha).toContain('1 ready');
    expect(alpha).toContain('1 idle');
    expect(alpha).toContain('1 backlog');
    expect(alpha).toContain('6 done');
    expect(alpha).toContain('1/4 steps');
    expect(tiles[1]?.textContent).toContain('1 working');
    expect(tiles[1]?.textContent).toContain('1 paused');
    expect(tiles[2]?.textContent).toContain('1 need you');
  });

  it('says a project has no cards when it has none and no session waits in it', () => {
    render(
      <DashboardView
        usage={null}
        cards={cards}
        sessions={[]}
        projects={projects}
        onOpenCard={vi.fn()}
        onShowProject={vi.fn()}
      />,
    );
    const gamma = within(section('Projects')).getAllByRole('button')[2];
    expect(gamma?.textContent).toContain('No cards');
  });

  it('shows the sessions of a project when its tile is clicked', async () => {
    const onShowProject = vi.fn();
    renderDashboard({ onShowProject });
    await userEvent.click(within(section('Projects')).getByRole('button', { name: /^beta/ }));
    expect(onShowProject).toHaveBeenCalledWith(2);
  });

  it('lists the last five done cards, newest first', () => {
    renderDashboard();
    expect(
      within(section('Recently done'))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Shipped 10', 'Shipped 9', 'Shipped 8', 'Shipped 7', 'Shipped 6']);
  });

  it('says so calmly when nothing needs you, works or is done', () => {
    render(
      <DashboardView
        usage={null}
        cards={[]}
        sessions={[]}
        projects={[]}
        onOpenCard={vi.fn()}
        onShowProject={vi.fn()}
      />,
    );
    expect(within(section('Needs you')).getByText('Nothing needs you.')).toBeDefined();
    expect(within(section('Working now')).getByText('No session is working.')).toBeDefined();
    expect(within(section('Ready')).getByText('No session has finished a turn.')).toBeDefined();
    expect(within(section('Projects')).getByText(/No projects yet/)).toBeDefined();
    expect(within(section('Recently done')).getByText('Nothing done yet.')).toBeDefined();
  });

  it('says it is loading until the cards arrive', () => {
    render(
      <DashboardView
        usage={null}
        cards={null}
        sessions={null}
        projects={null}
        onOpenCard={vi.fn()}
        onShowProject={vi.fn()}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });

  it('says the projects are loading until they arrive', () => {
    render(
      <DashboardView
        usage={null}
        cards={cards}
        sessions={[]}
        projects={null}
        onOpenCard={vi.fn()}
        onShowProject={vi.fn()}
      />,
    );
    expect(within(section('Projects')).getByRole('status').textContent).toBe('Loading…');
    expect(within(section('Projects')).queryByText(/No projects yet/)).toBeNull();
  });
});
