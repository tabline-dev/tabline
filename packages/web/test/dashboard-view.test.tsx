import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, SessionSummary } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const client = vi.hoisted(() => ({ createCardForSession: vi.fn() }));

vi.mock('../src/api/client.ts', () => client);

const { DashboardView } = await import('../src/components/DashboardView.tsx');

const todayAt = (time: string) => `2026-12-05T${time}:00.000+01:00`;
const yesterdayAt = (time: string) => `2026-12-04T${time}:00.000+01:00`;

function doneSteps(texts: readonly string[], doneAt: string, firstId = 1) {
  return texts.map((text, index) => ({ id: firstId + index, text, doneAt }));
}

const cards: CardSummary[] = [
  summaryOf(1, {
    title: 'Pick a cache',
    sessionState: 'asking',
    lastMessage: 'Benchmarks are in.',
    askingMessage: 'Redis or memcached?',
    recentDoneSteps: doneSteps(['Measure the hit rate'], todayAt('08:00')),
    nextStep: { id: 2, text: 'Choose the cache', started: false },
    lastActivityAt: todayAt('07:00'),
  }),
  summaryOf(2, {
    title: 'Rate limiter',
    sessionState: 'working',
    recentDoneSteps: [
      ...doneSteps(['Write the token bucket', 'Test the burst'], todayAt('09:00'), 10),
      ...doneSteps(['Sketch the limits'], yesterdayAt('15:00'), 20),
    ],
    nextStep: { id: 30, text: 'Wire it into the router', started: true },
    doneCount: 7,
    itemCount: 12,
    lastActivityAt: todayAt('09:30'),
  }),
  summaryOf(3, {
    title: 'Ship the release',
    status: 'done',
    doneCount: 2,
    itemCount: 2,
    sessionState: 'ended',
    recentDoneSteps: doneSteps(['Tag', 'Publish'], yesterdayAt('18:00'), 40),
  }),
  summaryOf(4, {
    title: 'Later',
    status: 'backlog',
    nextStep: { id: 50, text: 'Plan it', started: false },
  }),
];

const sessions: SessionSummary[] = [
  sessionSummaryOf('loose', {
    state: 'asking',
    projectName: 'infra',
    lastMessage: 'May I delete the cache?\nIt is 2 GB',
    askingMessage: 'Claude needs your permission to use Bash',
  }),
  sessionSummaryOf('bound', { state: 'asking', cardId: 1, cardTitle: 'Pick a cache' }),
  sessionSummaryOf('finished', { state: 'done', lastMessage: 'Cache cleared.' }),
];

const panel = (name: string) => screen.getByRole('region', { name });

function renderDashboard(
  overrides: {
    cards?: CardSummary[] | null;
    sessions?: SessionSummary[];
    onOpenCard?: (cardId: number) => void;
  } = {},
) {
  render(
    <DashboardView
      cards={overrides.cards === undefined ? cards : overrides.cards}
      sessions={overrides.sessions ?? sessions}
      usage={null}
      onOpenCard={overrides.onOpenCard ?? vi.fn()}
    />,
  );
}

function cardNamesIn(region: HTMLElement): (string | null)[] {
  return [...region.querySelectorAll('.dashboard-done-title')].map((title) => title.textContent);
}

describe('DashboardView', () => {
  beforeEach(() => {
    client.createCardForSession.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows only Needs you, Up next and Done under the Dashboard title', () => {
    renderDashboard();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Needs you', 'Up next', 'Done']);
  });

  it('sums up the day in one sentence under the title', () => {
    renderDashboard();
    expect(screen.getByText('3 steps done on 2 cards today. 2 things need you.')).toBeDefined();
  });

  it('leaves Needs you out and says nothing needs you when nothing waits', () => {
    renderDashboard({ cards: [], sessions: [] });
    expect(screen.getByText('Nothing done yet today. Nothing needs you.')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull();
  });

  it('shows each card and card-less session that waits for you as a tile with its question', () => {
    renderDashboard();
    const tiles = within(panel('Needs you')).getAllByRole('button');
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'Pick a cache, needs you',
      'May I delete the cache?, needs you',
    ]);
    expect(tiles[0]?.querySelector('.work-card-message')?.textContent).toBe('Redis or memcached?');
    expect(tiles[0]?.querySelector('.state-pill .indicator-asking')).not.toBeNull();
    expect(tiles[0]?.querySelector('.state-pill')?.textContent).toBe('Needs you');
    expect(tiles[0]?.querySelector('.work-card-open')?.textContent).toBe('Open');
    expect(tiles[1]?.querySelector('.work-card-message')?.textContent).toBe(
      'Claude needs your permission to use Bash',
    );
    expect(tiles[1]?.querySelector('.work-card-context')?.textContent).toBe('infra');
  });

  it('keeps a multi-line question to one line', () => {
    renderDashboard({
      cards: [summaryOf(1, { sessionState: 'asking', askingMessage: 'Which one?\nA or B' })],
      sessions: [],
    });
    expect(within(panel('Needs you')).getByText('Which one? A or B')).toBeDefined();
  });

  it('uses the full width of the view', () => {
    renderDashboard();
    expect(
      screen
        .getByRole('heading', { level: 1, name: 'Dashboard' })
        .parentElement?.classList.contains('page-wide'),
    ).toBe(true);
  });

  it('opens a card that needs you from its tile', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(panel('Needs you')).getByRole('button', { name: 'Pick a cache, needs you' }),
    );
    expect(onOpenCard).toHaveBeenCalledWith(1);
  });

  it('makes a card for a waiting session without one and opens it from its tile', async () => {
    client.createCardForSession.mockResolvedValue({ card: { id: 12 } });
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(
      within(panel('Needs you')).getByRole('button', {
        name: 'May I delete the cache?, needs you',
      }),
    );
    expect(client.createCardForSession).toHaveBeenCalledWith('loose');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
  });

  it('shows the steps done today by card, newest card first, with their count', () => {
    renderDashboard();
    const done = panel('Done');
    expect(within(done).getByRole('radio', { name: 'Today' })).toHaveProperty('checked', true);
    expect(cardNamesIn(done)).toEqual(['Rate limiter', 'Pick a cache']);
    expect(within(done).getByText('2 steps')).toBeDefined();
    expect(within(done).getByText('1 step')).toBeDefined();
    expect(within(done).getByText('Write the token bucket')).toBeDefined();
    expect(within(done).queryByText('Sketch the limits')).toBeNull();
  });

  it('switches Done to yesterday and to the last seven days', async () => {
    renderDashboard();
    const done = panel('Done');
    await userEvent.click(within(done).getByRole('radio', { name: 'Yesterday' }));
    expect(cardNamesIn(done)).toEqual(['Ship the release', 'Rate limiter']);
    expect(within(done).getByText('Sketch the limits')).toBeDefined();
    await userEvent.click(within(done).getByRole('radio', { name: '7 days' }));
    expect(cardNamesIn(done)).toEqual(['Rate limiter', 'Pick a cache', 'Ship the release']);
  });

  it('tags a card finished in the range', async () => {
    renderDashboard();
    const done = panel('Done');
    expect(within(done).queryByText('Card finished')).toBeNull();
    await userEvent.click(within(done).getByRole('radio', { name: 'Yesterday' }));
    const tag = within(done).getByText('Card finished');
    expect(tag.closest('li')?.querySelector('.dashboard-done-title')?.textContent).toBe(
      'Ship the release',
    );
  });

  it('shows the first three steps of a card and the rest on request', async () => {
    renderDashboard({
      cards: [
        summaryOf(1, {
          title: 'Big day',
          recentDoneSteps: doneSteps(['One', 'Two', 'Three', 'Four', 'Five'], todayAt('08:00')),
        }),
      ],
      sessions: [],
    });
    const done = panel('Done');
    expect(within(done).getByText('5 steps')).toBeDefined();
    expect(within(done).getByText('Three')).toBeDefined();
    expect(within(done).queryByText('Four')).toBeNull();
    await userEvent.click(within(done).getByRole('button', { name: 'and 2 more' }));
    expect(within(done).getByText('Five')).toBeDefined();
    expect(within(done).queryByRole('button', { name: 'and 2 more' })).toBeNull();
  });

  it('opens a card from its title under Done', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    await userEvent.click(within(panel('Done')).getByRole('button', { name: 'Rate limiter' }));
    expect(onOpenCard).toHaveBeenCalledWith(2);
  });

  it('says calmly when nothing was finished in the range', async () => {
    renderDashboard({ cards: [], sessions: [] });
    const done = panel('Done');
    expect(within(done).getByText('Nothing finished today.')).toBeDefined();
    await userEvent.click(within(done).getByRole('radio', { name: 'Yesterday' }));
    expect(within(done).getByText('Nothing finished yesterday.')).toBeDefined();
    await userEvent.click(within(done).getByRole('radio', { name: '7 days' }));
    expect(within(done).getByText('Nothing finished in the last 7 days.')).toBeDefined();
  });

  it('shows every other active card as a tile with its state, project and step in progress', () => {
    renderDashboard();
    const tiles = within(panel('Up next')).getAllByRole('button');
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual(['Rate limiter, working']);
    const [tile] = tiles;
    expect(tile?.querySelector('.work-card-title')?.textContent).toBe('Rate limiter');
    expect(tile?.querySelector('.work-card-context')?.textContent).toBe('alpha');
    expect(tile?.querySelector('.state-pill')?.textContent).toBe('Working');
    expect(tile?.querySelector('.state-pill .indicator-spinner')).not.toBeNull();
    expect(tile?.querySelector('.work-card-step')?.textContent).toBe(
      'Now: Wire it into the router',
    );
  });

  it('shows the icon of the session before the title of its tile, keeping the title as its name', () => {
    renderDashboard({
      cards: [summaryOf(8, { title: 'Iconic', sessionState: 'working', icon: '🧪' })],
      sessions: [sessionSummaryOf('waiting', { state: 'asking', title: 'Loose', icon: '🦄' })],
    });
    const [card] = within(panel('Up next')).getAllByRole('button');
    expect(card?.getAttribute('aria-label')).toBe('Iconic, working');
    const icon = card?.querySelector('.work-card-title .session-icon');
    expect(icon?.textContent).toBe('🧪');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    const [session] = within(panel('Needs you')).getAllByRole('button');
    expect(session?.querySelector('.work-card-title .session-icon')?.textContent).toBe('🦄');
  });

  it('shows the progress of the plan as a bar and a count of done steps', () => {
    renderDashboard();
    const tile = within(panel('Up next')).getByRole('button', { name: 'Rate limiter, working' });
    expect(tile.querySelector('.work-card-count')?.textContent).toBe('7 / 12 steps');
    expect(tile.querySelector<HTMLElement>('.work-card-bar-fill')?.style.width).toBe('58%');
    expect(tile.getAttribute('aria-describedby')).not.toBeNull();
    const details = (tile.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(details).toContain('7 / 12 steps');
    expect(details).toContain('Now: Wire it into the router');
  });

  it('leaves the progress out of a card without a plan', () => {
    renderDashboard({
      cards: [summaryOf(7, { title: 'Bare', sessionState: 'paused' })],
      sessions: [],
    });
    const tile = within(panel('Up next')).getByRole('button', { name: 'Bare, paused' });
    expect(tile.querySelector('.work-card-bar')).toBeNull();
    expect(tile.querySelector('.work-card-step')).toBeNull();
    expect(tile.querySelector('.state-pill .indicator-paused')).not.toBeNull();
  });

  it('opens a card from its tile with Enter', async () => {
    const onOpenCard = vi.fn();
    renderDashboard({ onOpenCard });
    within(panel('Up next')).getByRole('button', { name: 'Rate limiter, working' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onOpenCard).toHaveBeenCalledWith(2);
  });

  it('says calmly that nothing else is open when every active card needs you', () => {
    renderDashboard({ cards: [cards[0] as CardSummary], sessions: [] });
    expect(within(panel('Up next')).getByText('Nothing else is open.')).toBeDefined();
    expect(within(panel('Up next')).queryByText('No active cards.')).toBeNull();
  });

  it('describes each tile with its project as well as its progress', () => {
    renderDashboard();
    const tile = within(panel('Up next')).getByRole('button', { name: 'Rate limiter, working' });
    const description = (tile.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(description).toContain('alpha');
    expect(description).toContain('7 / 12 steps');
  });

  it('says so when no card is active', () => {
    renderDashboard({ cards: [], sessions: [] });
    expect(within(panel('Up next')).getByText('No active cards.')).toBeDefined();
  });

  it('leaves session management and usage to the other views', () => {
    renderDashboard();
    for (const name of ['Working now', 'Ready', 'Projects', 'Usage']) {
      expect(screen.queryByRole('region', { name })).toBeNull();
    }
    expect(screen.queryByText('Cache cleared.')).toBeNull();
  });

  it('says it is loading until the cards arrive', () => {
    renderDashboard({ cards: null });
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });
});
