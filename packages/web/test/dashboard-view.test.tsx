import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
    nextSteps: [{ id: 2, text: 'Choose the cache', status: 'waiting' }],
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
      { id: 30, text: 'Wire it into the router', status: 'in-progress' },
      { id: 31, text: 'Load test it', status: 'waiting' },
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
    nextSteps: [{ id: 50, text: 'Plan it', status: 'waiting' }],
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

function tilesIn(region: HTMLElement): HTMLElement[] {
  return within(region)
    .queryAllByRole('button')
    .filter((button) => button.classList.contains('work-card-button'));
}

function tileNamesIn(region: HTMLElement): (string | null)[] {
  return tilesIn(region).map((tile) => tile.getAttribute('aria-label'));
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

  it('names a paused next step on a tile', () => {
    renderDashboard({
      cards: [
        summaryOf(1, {
          title: 'Cache',
          sessionState: 'working',
          lastActivityAt: todayAt('09:00'),
          itemCount: 3,
          nextSteps: [
            { id: 5, text: 'Pick the store', status: 'in-progress' },
            { id: 6, text: 'Load test it', status: 'waiting' },
            { id: 7, text: 'Write the docs', status: 'paused' },
          ],
        }),
      ],
    });
    const next = document.querySelector('.work-card-next');
    const lines = [...(next?.querySelectorAll('.work-card-line') ?? [])];
    expect(lines.map((line) => line.textContent)).toEqual([
      'Now: Pick the store',
      'Load test it',
      'Paused: Write the docs',
    ]);
    expect(lines.map((line) => line.getAttribute('data-status'))).toEqual([
      'in-progress',
      'waiting',
      'paused',
    ]);
  });

  it('puts a card whose next step needs you in Needs you', () => {
    renderDashboard({
      cards: [
        summaryOf(1, {
          title: 'Cache',
          sessionState: 'working',
          lastActivityAt: todayAt('09:00'),
          itemCount: 1,
          nextSteps: [{ id: 5, text: 'Pick the store', status: 'needs-you' }],
        }),
      ],
    });
    expect(
      within(panel('Needs you')).getByRole('button', { name: 'Cache, needs you' }),
    ).toBeDefined();
    expect(within(panel('Up next')).queryByRole('button', { name: /Cache/ })).toBeNull();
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
          nextSteps: [{ id: 5, text: 'Keep going', status: 'waiting' }],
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
    const tiles = tilesIn(panel('Needs you'));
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
    const tiles = tilesIn(panel('Up next'));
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
    const [card] = tilesIn(panel('Up next'));
    expect(card?.getAttribute('aria-label')).toBe('Iconic, working');
    const icon = card?.querySelector('.work-card-title .session-icon');
    expect(icon?.textContent).toBe('🧪');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    const [session] = tilesIn(panel('Needs you'));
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

const widgetTitles = () =>
  screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

const storedOrder = () => {
  const raw = localStorage.getItem('tracker.dashboardOrder');
  return raw === null ? null : (JSON.parse(raw) as unknown);
};

const handle = (title: string) => screen.getByRole('button', { name: `Move ${title}` });

const announcement = () => document.querySelector('.dashboard-announcement')?.textContent;

function stackWidgetsVertically(viewport?: () => Element | null) {
  return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element,
  ) {
    if (viewport !== undefined && this === viewport()) {
      return DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 600 });
    }
    const widgets = [...document.querySelectorAll('[data-widget-id]')];
    const index = widgets.indexOf(this);
    const top = index < 0 ? 0 : index * 100;
    return DOMRect.fromRect({ x: 0, y: top, width: 400, height: index < 0 ? 0 : 90 });
  });
}

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query === '(prefers-reduced-motion: reduce)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe('DashboardView widget order', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, 'animate');
  });

  it('keeps the default layout: Needs you on its own row, Usage and Done stacked beside Up next', () => {
    const { container } = renderDashboard();
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    const side = container.querySelector('.dashboard-side');
    expect(
      side === null
        ? []
        : within(side as HTMLElement)
            .getAllByRole('heading')
            .map((h) => h.textContent),
    ).toEqual(['Usage', 'Done']);
    expect(storedOrder()).toBeNull();
  });

  it('gives every widget a move handle named after it', () => {
    renderDashboard();
    for (const title of ['Needs you', 'Up next', 'Usage', 'Done']) {
      expect(within(panel(title)).getByRole('button', { name: `Move ${title}` })).toBeDefined();
    }
  });

  it('shows the stored order', () => {
    localStorage.setItem('tracker.dashboardOrder', '["done","usage","needs-you","up-next"]');
    renderDashboard();
    expect(widgetTitles()).toEqual(['Done', 'Usage', 'Needs you', 'Up next']);
  });

  it('cleans a stored order of unknown ids and adds the missing widgets', () => {
    localStorage.setItem('tracker.dashboardOrder', '["bogus","done","usage"]');
    renderDashboard();
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Done', 'Usage']);
  });

  it('moves a widget with the keyboard, announces its position and stores the order on drop', async () => {
    renderDashboard();
    handle('Up next').focus();
    await userEvent.keyboard('{Enter}');
    expect(announcement()).toBe('Up next picked up, position 2 of 4');
    await userEvent.keyboard('{ArrowDown}');
    expect(widgetTitles()).toEqual(['Needs you', 'Usage', 'Up next', 'Done']);
    expect(announcement()).toBe('Up next, position 3 of 4');
    expect(document.activeElement).toBe(handle('Up next'));
    expect(storedOrder()).toBeNull();
    await userEvent.keyboard('{ArrowRight}');
    expect(announcement()).toBe('Up next, position 4 of 4');
    await userEvent.keyboard(' ');
    expect(storedOrder()).toEqual(['needs-you', 'usage', 'done', 'up-next']);
    expect(announcement()).toBe('Up next dropped, position 4 of 4');
    await userEvent.keyboard('{ArrowUp}');
    expect(widgetTitles()).toEqual(['Needs you', 'Usage', 'Done', 'Up next']);
  });

  it('picks up and drops a widget on a click without a pointer, as screen readers send', () => {
    renderDashboard();
    fireEvent.click(handle('Usage'));
    expect(announcement()).toBe('Usage picked up, position 3 of 4');
    fireEvent.keyDown(handle('Usage'), { key: 'ArrowDown' });
    fireEvent.click(handle('Usage'));
    expect(storedOrder()).toEqual(['needs-you', 'up-next', 'done', 'usage']);
  });

  it('ignores a mouse click on the handle', () => {
    renderDashboard();
    fireEvent.click(handle('Usage'), { detail: 1 });
    expect(handle('Usage').getAttribute('aria-pressed')).toBe('false');
  });

  it('puts a widget back where it was when the keyboard move is cancelled with Escape', async () => {
    renderDashboard();
    handle('Done').focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowUp}{ArrowLeft}');
    expect(widgetTitles()).toEqual(['Needs you', 'Done', 'Up next', 'Usage']);
    await userEvent.keyboard('{Escape}');
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    expect(announcement()).toBe('Done move cancelled, position 4 of 4');
    expect(storedOrder()).toBeNull();
  });

  it('counts positions among the widgets shown, keeping a hidden one in its slot', async () => {
    localStorage.setItem('tracker.dashboardOrder', '["up-next","needs-you","usage","done"]');
    renderDashboard({ sessions: [], cards: cards.filter((summary) => summary.card.id !== 1) });
    expect(widgetTitles()).toEqual(['Up next', 'Usage', 'Done']);
    handle('Done').focus();
    await userEvent.keyboard('{Enter}');
    expect(announcement()).toBe('Done picked up, position 3 of 3');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{Enter}');
    expect(storedOrder()).toEqual(['done', 'needs-you', 'up-next', 'usage']);
  });

  it('drags a widget with the mouse, showing it where it will land, and stores the drop', () => {
    stackWidgetsVertically();
    renderDashboard();
    const grip = handle('Done');
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 112,
    });
    expect(widgetTitles()).toEqual(['Needs you', 'Done', 'Up next', 'Usage']);
    expect(panel('Done').classList.contains('widget-dragged')).toBe(true);
    expect(storedOrder()).toBeNull();
    fireEvent.pointerUp(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 112,
    });
    expect(storedOrder()).toEqual(['needs-you', 'done', 'up-next', 'usage']);
    expect(panel('Done').classList.contains('widget-dragged')).toBe(false);
  });

  it('ignores a mouse press on the handle that moves less than 4 pixels', () => {
    stackWidgetsVertically();
    renderDashboard();
    const grip = handle('Needs you');
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(handle('Needs you'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 13,
    });
    fireEvent.pointerUp(handle('Needs you'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 13,
    });
    expect(panel('Needs you').classList.contains('widget-dragged')).toBe(false);
    expect(storedOrder()).toBeNull();
  });

  it('puts the widget back when the pointer drag is cancelled', () => {
    stackWidgetsVertically();
    renderDashboard();
    const grip = handle('Done');
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 112,
    });
    fireEvent.pointerCancel(handle('Done'), { pointerId: 1, pointerType: 'mouse' });
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    expect(storedOrder()).toBeNull();
  });

  it('starts a touch drag only after a long press on the handle', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00+01:00'));
    stackWidgetsVertically();
    renderDashboard();
    const grip = handle('Usage');
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
      clientY: 210,
    });
    act(() => {
      vi.advanceTimersByTime(299);
    });
    fireEvent.pointerMove(handle('Usage'), {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
      clientY: 10,
    });
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    fireEvent.pointerUp(handle('Usage'), {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 3,
      pointerType: 'touch',
      clientX: 10,
      clientY: 210,
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(panel('Usage').classList.contains('widget-dragged')).toBe(true);
    fireEvent.pointerMove(handle('Usage'), {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerUp(handle('Usage'), {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 10,
      clientY: 10,
    });
    expect(storedOrder()).toEqual(['usage', 'needs-you', 'up-next', 'done']);
  });

  it('lets a touch that moves before the long press scroll the page instead', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00+01:00'));
    stackWidgetsVertically();
    renderDashboard();
    const grip = handle('Usage');
    fireEvent.pointerDown(grip, {
      button: 0,
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
      clientY: 210,
    });
    fireEvent.pointerMove(handle('Usage'), {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
      clientY: 240,
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(panel('Usage').classList.contains('widget-dragged')).toBe(false);
  });

  it('animates the widgets that shift, unless motion is reduced', () => {
    stackWidgetsVertically();
    const animate = vi.fn(() => ({ finished: new Promise<void>(() => undefined) }));
    Element.prototype.animate = animate as unknown as Element['animate'];
    stubReducedMotion(false);
    renderDashboard();
    handle('Usage').focus();
    fireEvent.keyDown(handle('Usage'), { key: 'Enter' });
    fireEvent.keyDown(handle('Usage'), { key: 'ArrowUp' });
    expect(animate).toHaveBeenCalled();
    animate.mockClear();
    stubReducedMotion(true);
    fireEvent.keyDown(handle('Usage'), { key: 'ArrowUp' });
    expect(widgetTitles()).toEqual(['Usage', 'Needs you', 'Up next', 'Done']);
    expect(animate).not.toHaveBeenCalled();
  });

  const mouseDrag = (title: string, fromY: number, toY: number) => {
    fireEvent.pointerDown(handle(title), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: fromY,
    });
    fireEvent.pointerMove(handle(title), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: toY,
    });
    fireEvent.pointerUp(handle(title), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: toY,
    });
  };

  it('puts a lifted keyboard move back when the page is clicked elsewhere, so a mouse drag works after', async () => {
    stackWidgetsVertically();
    renderDashboard();
    handle('Done').focus();
    await userEvent.keyboard('{Enter}{ArrowUp}');
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Done', 'Usage']);
    fireEvent.pointerDown(document.body, { button: 0, pointerId: 1, pointerType: 'mouse' });
    fireEvent.blur(handle('Done'));
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    expect(handle('Done').getAttribute('aria-pressed')).toBe('false');
    expect(storedOrder()).toBeNull();
    mouseDrag('Done', 310, 112);
    expect(storedOrder()).toEqual(['needs-you', 'done', 'up-next', 'usage']);
  });

  it('drops a lifted keyboard move where it is when the window loses focus, so a mouse drag works after', async () => {
    stackWidgetsVertically();
    renderDashboard();
    handle('Done').focus();
    await userEvent.keyboard('{Enter}{ArrowUp}');
    fireEvent.blur(window);
    expect(storedOrder()).toEqual(['needs-you', 'up-next', 'done', 'usage']);
    expect(handle('Done').getAttribute('aria-pressed')).toBe('false');
    mouseDrag('Done', 210, 12);
    expect(storedOrder()).toEqual(['done', 'needs-you', 'up-next', 'usage']);
  });

  it('drops a lifted keyboard move when its handle loses focus to nothing', async () => {
    renderDashboard();
    handle('Done').focus();
    await userEvent.keyboard('{Enter}{ArrowUp}');
    await act(async () => {
      handle('Done').blur();
      await Promise.resolve();
    });
    expect(storedOrder()).toEqual(['needs-you', 'up-next', 'done', 'usage']);
    expect(handle('Done').getAttribute('aria-pressed')).toBe('false');
  });

  it('starts a mouse drag from another handle while a keyboard move is lifted', async () => {
    stackWidgetsVertically();
    renderDashboard();
    handle('Usage').focus();
    await userEvent.keyboard('{Enter}');
    mouseDrag('Done', 310, 112);
    expect(storedOrder()).toEqual(['needs-you', 'done', 'up-next', 'usage']);
  });

  it('makes one move for one hover while the shift animation still runs', async () => {
    stackWidgetsVertically();
    const finishers: (() => void)[] = [];
    Element.prototype.animate = vi.fn(() => ({
      finished: new Promise<void>((resolve) => {
        finishers.push(resolve);
      }),
    })) as unknown as Element['animate'];
    renderDashboard();
    fireEvent.pointerDown(handle('Done'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 112,
    });
    expect(widgetTitles()).toEqual(['Needs you', 'Done', 'Up next', 'Usage']);
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 250,
    });
    expect(widgetTitles()).toEqual(['Needs you', 'Done', 'Up next', 'Usage']);
    await act(async () => {
      for (const finish of finishers) finish();
      await Promise.resolve();
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 250,
    });
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Done', 'Usage']);
  });

  it('keeps the expansion of Done when another widget moves in the run', async () => {
    renderDashboard({
      cards: [
        summaryOf(1, {
          title: 'Big day',
          recentDoneSteps: doneSteps(['One', 'Two', 'Three', 'Four', 'Five'], todayAt('08:00')),
        }),
      ],
      sessions: [],
    });
    await userEvent.click(within(panel('Done')).getByRole('button', { name: 'and 2 more' }));
    handle('Usage').focus();
    await userEvent.keyboard('{Enter}{ArrowUp}{Enter}');
    expect(widgetTitles()).toEqual(['Usage', 'Up next', 'Done']);
    expect(within(panel('Done')).getByText('Five')).toBeDefined();
  });

  it('scrolls the page while a mouse drag is held near the bottom edge', () => {
    let frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
    const { container } = renderDashboard();
    const scroller = container.querySelector('.dashboard-widgets')?.parentElement ?? container;
    scroller.style.overflowY = 'auto';
    stackWidgetsVertically(() => scroller);
    fireEvent.pointerDown(handle('Done'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 590,
    });
    act(() => {
      frames.shift()?.();
    });
    expect(scroller.scrollTop).toBeGreaterThan(0);
    const scrolledTo = scroller.scrollTop;
    fireEvent.pointerUp(handle('Done'), { pointerId: 1, pointerType: 'mouse' });
    act(() => {
      frames.shift()?.();
    });
    expect(scroller.scrollTop).toBe(scrolledTo);
  });

  it('does not scroll while a mouse drag stays away from the edges', () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    const { container } = renderDashboard();
    const scroller = container.querySelector('.dashboard-widgets')?.parentElement ?? container;
    scroller.style.overflowY = 'auto';
    stackWidgetsVertically(() => scroller);
    fireEvent.pointerDown(handle('Done'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 300,
    });
    expect(frames).toHaveLength(0);
  });

  it('announces where a pointer drag dropped the widget', () => {
    stackWidgetsVertically();
    renderDashboard();
    mouseDrag('Done', 310, 112);
    expect(announcement()).toBe('Done dropped, position 2 of 4');
  });

  it('says so when a keyboard move reaches the first or last position', async () => {
    renderDashboard();
    handle('Needs you').focus();
    await userEvent.keyboard('{Enter}{ArrowUp}');
    expect(announcement()).toBe('Needs you, already first');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(announcement()).toBe('Needs you, already last');
    expect(widgetTitles()).toEqual(['Up next', 'Usage', 'Done', 'Needs you']);
  });

  it('puts the widget back when Escape is pressed during a pointer drag', () => {
    stackWidgetsVertically();
    renderDashboard();
    fireEvent.pointerDown(handle('Done'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 112,
    });
    expect(widgetTitles()).toEqual(['Needs you', 'Done', 'Up next', 'Usage']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    fireEvent.pointerUp(handle('Done'), { pointerId: 1, pointerType: 'mouse' });
    expect(storedOrder()).toBeNull();
  });

  it('stores nothing and stops listening when the dashboard unmounts mid-drag', () => {
    stackWidgetsVertically();
    const cancelFrame = vi.fn();
    vi.stubGlobal('requestAnimationFrame', () => 7);
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);
    const { container, unmount } = renderDashboard();
    const scroller = container.querySelector('.dashboard-widgets')?.parentElement ?? container;
    scroller.style.overflowY = 'auto';
    stackWidgetsVertically(() => scroller);
    fireEvent.pointerDown(handle('Done'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 310,
    });
    fireEvent.pointerMove(handle('Done'), {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 590,
    });
    unmount();
    expect(cancelFrame).toHaveBeenCalledWith(7);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(storedOrder()).toBeNull();
  });

  it('forgets a touch long press when the dashboard unmounts before it fires', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-12-05T10:00:00+01:00'));
    const { unmount } = renderDashboard();
    fireEvent.pointerDown(handle('Usage'), {
      button: 0,
      pointerId: 2,
      pointerType: 'touch',
      clientX: 10,
      clientY: 210,
    });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restores the default layout from Reset layout', async () => {
    localStorage.setItem('tracker.dashboardOrder', '["done","usage","needs-you","up-next"]');
    renderDashboard();
    await userEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(widgetTitles()).toEqual(['Needs you', 'Up next', 'Usage', 'Done']);
    expect(storedOrder()).toEqual(['needs-you', 'up-next', 'usage', 'done']);
    expect(screen.getByRole('button', { name: 'Reset layout' }).hasAttribute('disabled')).toBe(
      true,
    );
  });
});
