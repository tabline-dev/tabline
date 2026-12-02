import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardView } from '../src/components/DashboardView.tsx';
import { summaryOf } from './card-summaries.ts';

const projects = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
  { id: 3, name: 'gamma', path: '/c' },
];

const cards = [
  summaryOf(1, {
    title: 'Pick a cache',
    sessionState: 'waiting_for_you',
    lastMessage: 'Redis or memcached?',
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

const section = (name: string) => screen.getByRole('region', { name });

function renderDashboard(overrides: { onOpenCard?: () => void; onShowProject?: () => void } = {}) {
  render(
    <DashboardView
      cards={cards}
      projects={projects}
      onOpenCard={overrides.onOpenCard ?? vi.fn()}
      onShowProject={overrides.onShowProject ?? vi.fn()}
    />,
  );
}

describe('DashboardView', () => {
  beforeEach(() => {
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
    ).toEqual(['Needs you', 'Working now', 'Projects', 'Recently done']);
  });

  it('lists each card that needs you with its project and last message', () => {
    renderDashboard();
    const row = within(section('Needs you')).getByRole('listitem');
    expect(row.textContent).toContain('Pick a cache');
    expect(row.textContent).toContain('alpha');
    expect(row.textContent).toContain('Redis or memcached?');
    expect(row.querySelector('.indicator-breathing')).not.toBeNull();
  });

  it('opens a card that needs you from its Open button', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(section('Needs you')).getByRole('button', { name: 'Open Pick a cache' }),
    );
    expect(onOpenCard).toHaveBeenCalledWith(1);
  });

  it('lists each working card with its project and the time since its last activity', () => {
    renderDashboard();
    const row = within(section('Working now')).getByRole('listitem');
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

  it('shows a tile per project with its counts per group and its plan progress', () => {
    renderDashboard();
    const tiles = within(section('Projects')).getAllByRole('button');
    expect(tiles.map((tile) => tile.querySelector('.project-tile-name')?.textContent)).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    const alpha = tiles[0]?.textContent ?? '';
    expect(alpha).toContain('1 need you');
    expect(alpha).toContain('1 idle');
    expect(alpha).toContain('1 backlog');
    expect(alpha).toContain('6 done');
    expect(alpha).toContain('1/4 steps');
    expect(tiles[1]?.textContent).toContain('1 working');
    expect(tiles[2]?.textContent).toContain('No cards');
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
    render(<DashboardView cards={[]} projects={[]} onOpenCard={vi.fn()} onShowProject={vi.fn()} />);
    expect(within(section('Needs you')).getByText('Nothing needs you.')).toBeDefined();
    expect(within(section('Working now')).getByText('No session is working.')).toBeDefined();
    expect(within(section('Projects')).getByText(/No projects yet/)).toBeDefined();
    expect(within(section('Recently done')).getByText('Nothing done yet.')).toBeDefined();
  });

  it('says it is loading until the cards arrive', () => {
    render(
      <DashboardView cards={null} projects={null} onOpenCard={vi.fn()} onShowProject={vi.fn()} />,
    );
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });

  it('says the projects are loading until they arrive', () => {
    render(
      <DashboardView cards={cards} projects={null} onOpenCard={vi.fn()} onShowProject={vi.fn()} />,
    );
    expect(within(section('Projects')).getByRole('status').textContent).toBe('Loading…');
    expect(within(section('Projects')).queryByText(/No projects yet/)).toBeNull();
  });
});
