import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, SessionSummary, UsageSnapshot } from '@tracker/core/types';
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
    nextSteps: [{ id: 2, text: 'Choose the cache', started: false }],
    lastActivityAt: todayAt('07:00'),
  }),
  summaryOf(2, {
    title: 'Rate limiter',
    sessionState: 'working',
    recentDoneSteps: [
      ...doneSteps(['Write the token bucket', 'Test the burst'], todayAt('09:00'), 10),
      ...doneSteps(['Sketch the limits'], yesterdayAt('15:00'), 20),
    ],
    nextSteps: [
      { id: 30, text: 'Wire it into the router', started: true },
      { id: 31, text: 'Load test it', started: false },
    ],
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
    nextSteps: [{ id: 50, text: 'Plan it', started: false }],
  }),
  summaryOf(5, {
    title: 'Docs sweep',
    sessionState: 'done',
    lastActivityAt: yesterdayAt('16:00'),
    lastNote: { body: 'Rewrite the\nintro first', createdAt: yesterdayAt('16:00') },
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
    usage?: UsageSnapshot | null;
    onOpenCard?: (cardId: number) => void;
  } = {},
) {
  return render(
    <DashboardView
      cards={overrides.cards === undefined ? cards : overrides.cards}
      sessions={overrides.sessions ?? sessions}
      usage={overrides.usage ?? null}
      onOpenCard={overrides.onOpenCard ?? vi.fn()}
    />,
  );
}

function cardNamesIn(region: HTMLElement): (string | null)[] {
  return [...region.querySelectorAll('.dashboard-done-title')].map((title) => title.textContent);
}

function tileNamesIn(region: HTMLElement): (string | null)[] {
  return within(region)
    .queryAllByRole('button')
    .map((tile) => tile.getAttribute('aria-label'));
}

const choosePeriod = (name: string) => userEvent.click(screen.getByRole('radio', { name }));

const usage: UsageSnapshot = {
  fiveHour: { usedPercent: 42.6, resetsAt: todayAt('13:00') },
  sevenDay: { usedPercent: 81, resetsAt: '2026-12-09T09:00:00.000+01:00' },
  observedAt: todayAt('09:58'),
};

describe('DashboardView', () => {
  beforeEach(() => {
    localStorage.clear();
    client.createCardForSession.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lays the page out as Needs you, Up next, Usage and Done widgets, each a named region', () => {
    renderDashboard();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    for (const name of ['Needs you', 'Up next', 'Usage', 'Done']) {
      expect(panel(name).classList.contains('widget')).toBe(true);
    }
  });

  it('puts no summary sentence under the title', () => {
    const { container } = renderDashboard();
    expect(container.querySelector('.page-subtitle')).toBeNull();
    expect(screen.queryByText(/needs? you\./)).toBeNull();
    expect(screen.queryByText(/done on/)).toBeNull();
  });

  it('leaves Needs you out when nothing waits', () => {
    renderDashboard({ cards: [], sessions: [] });
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull();
  });

  it('offers one period filter for the whole page, Today by default', () => {
    renderDashboard();
    const filter = screen.getByRole('radiogroup', { name: 'Period' });
    expect(
      within(filter)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('value')),
    ).toEqual(['today', 'yesterday', 'week', 'all']);
    expect(
      within(filter)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['Today', 'Yesterday', 'This week', 'All']);
    expect(within(filter).getByRole('radio', { name: 'Today' })).toHaveProperty('checked', true);
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
  });

  it('shows in Up next only the cards worked on in the chosen period', async () => {
    renderDashboard();
    expect(tileNamesIn(panel('Up next'))).toEqual(['Rate limiter, working']);
    await choosePeriod('Yesterday');
    expect(tileNamesIn(panel('Up next'))).toEqual(['Rate limiter, working', 'Docs sweep, ready']);
    await choosePeriod('Today');
    expect(tileNamesIn(panel('Up next'))).not.toContain('Docs sweep, ready');
    await choosePeriod('All');
    expect(tileNamesIn(panel('Up next'))).toEqual(['Rate limiter, working', 'Docs sweep, ready']);
  });

  it('keeps every card that needs you whatever the period', async () => {
    renderDashboard();
    await choosePeriod('Yesterday');
    expect(tileNamesIn(panel('Needs you'))).toEqual([
      'Pick a cache, needs you',
      'May I delete the cache?, needs you',
    ]);
  });

  it('remembers the chosen period', async () => {
    const first = renderDashboard();
    await choosePeriod('This week');
    first.unmount();
    renderDashboard();
    expect(screen.getByRole('radio', { name: 'This week' })).toHaveProperty('checked', true);
  });

  it('says calmly when no card was worked on in the period', async () => {
    renderDashboard({
      cards: [summaryOf(9, { sessionState: 'working', lastActivityAt: todayAt('09:00') })],
      sessions: [],
    });
    await choosePeriod('Yesterday');
    expect(within(panel('Up next')).getByText('No card was worked on yesterday.')).toBeDefined();
  });

  it('shows on a tile the steps done in the period and the steps next, the one in progress first', () => {
    renderDashboard();
    const tile = within(panel('Up next')).getByRole('button', { name: 'Rate limiter, working' });
    const done = tile.querySelector('.work-card-done');
    expect(done?.querySelector('.work-card-block-label')?.textContent).toBe('Done');
    expect(
      [...(done?.querySelectorAll('.work-card-line') ?? [])].map((line) => line.textContent),
    ).toEqual(['Test the burst', 'Write the token bucket']);
    const next = tile.querySelector('.work-card-next');
    expect(next?.querySelector('.work-card-block-label')?.textContent).toBe('Next');
    const nextLines = [...(next?.querySelectorAll('.work-card-line') ?? [])];
    expect(nextLines.map((line) => line.textContent)).toEqual([
      'Now: Wire it into the router',
      'Load test it',
    ]);
    expect(nextLines[0]?.classList.contains('work-card-line-started')).toBe(true);
  });

  it('counts the done steps a tile does not show', () => {
    renderDashboard({
      cards: [
        summaryOf(1, {
          title: 'Busy',
          sessionState: 'working',
          lastActivityAt: todayAt('09:00'),
          doneCount: 5,
          itemCount: 9,
          recentDoneSteps: doneSteps(['One', 'Two', 'Three', 'Four', 'Five'], todayAt('08:00')),
        }),
      ],
      sessions: [],
    });
    const tile = within(panel('Up next')).getByRole('button', { name: 'Busy, working' });
    expect(tile.querySelectorAll('.work-card-done .work-card-line')).toHaveLength(3);
    expect(tile.querySelector('.work-card-done .work-card-more')?.textContent).toBe('+2 more');
  });

  it('says on a tile with a plan that nothing was checked off in the period', async () => {
    renderDashboard({
      cards: [
        summaryOf(1, {
          title: 'Slow',
          sessionState: 'working',
          lastActivityAt: todayAt('09:00'),
          doneCount: 1,
          itemCount: 3,
          recentDoneSteps: doneSteps(['Old step'], yesterdayAt('08:00')),
          latestDoneSteps: doneSteps(['Old step'], yesterdayAt('08:00')),
          nextSteps: [{ id: 5, text: 'Keep going', started: false }],
        }),
      ],
      sessions: [],
    });
    const tile = () => within(panel('Up next')).getByRole('button', { name: 'Slow, working' });
    expect(tile().querySelector('.work-card-done .work-card-empty')?.textContent).toBe(
      'Nothing checked off today',
    );
    await choosePeriod('All');
    expect(tile().querySelector('.work-card-done .work-card-line')?.textContent).toBe('Old step');
  });

  it('leaves the Done block out of a tile without a plan', () => {
    renderDashboard({
      cards: [
        summaryOf(6, { title: 'Bare', sessionState: 'working', lastActivityAt: todayAt('09:00') }),
      ],
      sessions: [],
    });
    const tile = within(panel('Up next')).getByRole('button', { name: 'Bare, working' });
    expect(tile.querySelector('.work-card-done')).toBeNull();
  });

  it('shows the last note on a tile without a plan, or that it has no plan yet', () => {
    renderDashboard({
      cards: [
        summaryOf(5, {
          title: 'Docs sweep',
          sessionState: 'done',
          lastActivityAt: todayAt('09:00'),
          lastNote: { body: 'Rewrite the\nintro first', createdAt: todayAt('09:00') },
        }),
        summaryOf(6, { title: 'Bare', sessionState: 'working', lastActivityAt: todayAt('09:00') }),
      ],
      sessions: [],
    });
    const noted = within(panel('Up next')).getByRole('button', { name: 'Docs sweep, ready' });
    expect(noted.querySelector('.work-card-note')?.textContent).toBe('Rewrite the intro first');
    const bare = within(panel('Up next')).getByRole('button', { name: 'Bare, working' });
    expect(bare.querySelector('.work-card-note')?.textContent).toBe('No plan yet');
  });

  it('shows the Claude Code usage windows as bars in their own widget', () => {
    renderDashboard({ usage });
    const meters = within(panel('Usage')).getAllByRole('meter');
    expect(meters.map((meter) => meter.getAttribute('aria-label'))).toEqual([
      '5-hour window',
      '7-day window',
    ]);
    expect(within(panel('Usage')).getByText('42%')).toBeDefined();
    expect(within(panel('Usage')).getByText('resets at 13:00')).toBeDefined();
  });

  it('says in the usage widget when no usage was reported yet', () => {
    renderDashboard();
    expect(within(panel('Usage')).getByText(/No usage reported yet/)).toBeDefined();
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
        .closest('.page')
        ?.classList.contains('page-wide'),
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
    expect(cardNamesIn(done)).toEqual(['Rate limiter', 'Pick a cache']);
    expect(within(done).getByText('2 steps')).toBeDefined();
    expect(within(done).getByText('1 step')).toBeDefined();
    expect(within(done).getByText('Write the token bucket')).toBeDefined();
    expect(within(done).queryByText('Sketch the limits')).toBeNull();
  });

  it('follows the period filter in Done', async () => {
    renderDashboard();
    await choosePeriod('Yesterday');
    expect(cardNamesIn(panel('Done'))).toEqual(['Ship the release', 'Rate limiter']);
    expect(within(panel('Done')).getByText('Sketch the limits')).toBeDefined();
    await choosePeriod('This week');
    expect(cardNamesIn(panel('Done'))).toEqual([
      'Rate limiter',
      'Pick a cache',
      'Ship the release',
    ]);
  });

  it('tags a card finished in the range', async () => {
    renderDashboard();
    const done = panel('Done');
    expect(within(done).queryByText('Card finished')).toBeNull();
    await choosePeriod('Yesterday');
    const tag = within(panel('Done')).getByText('Card finished');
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
    expect(within(panel('Done')).getByText('Nothing finished today.')).toBeDefined();
    await choosePeriod('Yesterday');
    expect(within(panel('Done')).getByText('Nothing finished yesterday.')).toBeDefined();
    await choosePeriod('This week');
    expect(within(panel('Done')).getByText('Nothing finished this week.')).toBeDefined();
    await choosePeriod('All');
    expect(within(panel('Done')).getByText('Nothing finished yet.')).toBeDefined();
  });

  it('shows every other active card worked on today as a tile with its state and project', () => {
    renderDashboard();
    const tiles = within(panel('Up next')).getAllByRole('button');
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual(['Rate limiter, working']);
    const [tile] = tiles;
    expect(tile?.querySelector('.work-card-title')?.textContent).toBe('Rate limiter');
    expect(tile?.querySelector('.work-card-context')?.textContent).toBe('alpha');
    expect(tile?.querySelector('.state-pill')?.textContent).toBe('Working');
    expect(tile?.querySelector('.state-pill .indicator-spinner')).not.toBeNull();
  });

  it('shows the icon of the session before the title of its tile, keeping the title as its name', () => {
    renderDashboard({
      cards: [
        summaryOf(8, {
          title: 'Iconic',
          sessionState: 'working',
          icon: '🧪',
          lastActivityAt: todayAt('09:00'),
        }),
      ],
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
    expect(details).toContain('Test the burst');
  });

  it('leaves the progress out of a card without a plan', () => {
    renderDashboard({
      cards: [
        summaryOf(7, { title: 'Bare', sessionState: 'paused', lastActivityAt: todayAt('09:00') }),
      ],
      sessions: [],
    });
    const tile = within(panel('Up next')).getByRole('button', { name: 'Bare, paused' });
    expect(tile.querySelector('.work-card-bar')).toBeNull();
    expect(tile.querySelector('.work-card-next')).toBeNull();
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

  it('says so when no card is active at all', async () => {
    renderDashboard({ cards: [], sessions: [] });
    await choosePeriod('All');
    expect(within(panel('Up next')).getByText('No active cards.')).toBeDefined();
  });

  it('leaves session management to the other views', () => {
    renderDashboard();
    for (const name of ['Working now', 'Ready', 'Projects']) {
      expect(screen.queryByRole('region', { name })).toBeNull();
    }
    expect(screen.queryByText('Cache cleared.')).toBeNull();
  });

  it('says it is loading until the cards arrive', () => {
    renderDashboard({ cards: null });
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });
});
