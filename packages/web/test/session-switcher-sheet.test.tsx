import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorTab } from '../src/components/EditorTabs.tsx';
import { summaryOf } from './card-summaries.ts';

vi.mock('../src/api/client.ts', () => ({
  endSession: vi.fn(),
  pauseSession: vi.fn(),
  setSessionIcon: vi.fn(),
  updateCard: vi.fn(),
  getSessionTelegram: vi.fn(() => new Promise(() => undefined)),
  getSessionProxy: vi.fn(() => new Promise(() => undefined)),
  getTelegramStatus: vi.fn(() => new Promise(() => undefined)),
}));

const { SessionSwitcher } = await import('../src/components/SessionSwitcher.tsx');

const tabs: readonly EditorTab[] = [
  {
    cardId: 1,
    title: 'Rate limiter',
    projectName: 'api',
    group: 'needs-you',
    summary: summaryOf(1, {
      title: 'Rate limiter',
      projectName: 'api',
      sessionState: 'asking',
      doneCount: 7,
      itemCount: 12,
      icon: '🧪',
    }),
  },
  {
    cardId: 2,
    title: 'Dark theme',
    projectName: 'web',
    group: 'working',
    summary: summaryOf(2, { title: 'Dark theme', projectName: 'web', sessionState: 'working' }),
  },
];

const handlers = {
  onSwitch: vi.fn(),
  onCloseTab: vi.fn(),
  onOpenSessionPicker: vi.fn(),
  onOpenCardPicker: vi.fn(),
  onSessionRefusal: vi.fn(),
  onDismiss: vi.fn(),
};

function renderSwitcher(shownTabs: readonly EditorTab[] = tabs, activeCardId: number | null = 2) {
  render(<SessionSwitcher tabs={shownTabs} activeCardId={activeCardId} {...handlers} />);
}

const sheet = () => screen.getByRole('dialog', { name: 'Sessions' });
const row = (name: string | RegExp) => within(sheet()).getByRole('button', { name });

describe('SessionSwitcher', () => {
  beforeEach(() => {
    for (const handler of Object.values(handlers)) handler.mockReset();
  });

  it('lists every open session as a button named by its title and state', () => {
    renderSwitcher();
    expect(row('Rate limiter, needs you')).toBeDefined();
    expect(row('Dark theme, working')).toBeDefined();
  });

  it('marks the active session', () => {
    renderSwitcher();
    expect(row('Dark theme, working').getAttribute('aria-current')).toBe('true');
    expect(row('Rate limiter, needs you').getAttribute('aria-current')).toBeNull();
  });

  it('describes each session by its project, card status and steps on a second line', () => {
    renderSwitcher();
    const entry = row('Rate limiter, needs you');
    const details = document.getElementById(entry.getAttribute('aria-describedby') ?? '');
    expect(details?.textContent).toBe('api · In progress · 7/12 steps');
    expect(entry.contains(details)).toBe(true);
    expect(entry.querySelector('.session-icon')?.textContent).toBe('🧪');
  });

  it('switches to a session on a tap of its row', async () => {
    renderSwitcher();
    await userEvent.click(row('Rate limiter, needs you'));
    expect(handlers.onSwitch).toHaveBeenCalledWith(1);
  });

  it('closes the tab of a session from its row without switching to it', async () => {
    renderSwitcher();
    await userEvent.click(row('Close Rate limiter'));
    expect(handlers.onCloseTab).toHaveBeenCalledWith(1);
    expect(handlers.onSwitch).not.toHaveBeenCalled();
  });

  it('keeps the session settings of each session at hand', () => {
    renderSwitcher();
    expect(row('Session settings of Rate limiter')).toBeDefined();
    expect(row('Session settings of Dark theme')).toBeDefined();
  });

  it('opens the session picker and the card picker from its foot', async () => {
    renderSwitcher();
    await userEvent.click(row('Open another session…'));
    expect(handlers.onOpenSessionPicker).toHaveBeenCalled();
    await userEvent.click(row('Open a card…'));
    expect(handlers.onOpenCardPicker).toHaveBeenCalled();
  });

  it('offers only the open actions without an open session', () => {
    renderSwitcher([], null);
    const buttons = within(sheet()).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Open another session…',
      'Open a card…',
    ]);
  });

  it('closes only the settings popover on Escape inside it', async () => {
    renderSwitcher();
    await userEvent.click(row('Session settings of Dark theme'));
    const settings = screen.getByRole('dialog', { name: 'Session settings' });
    fireEvent.keyDown(within(settings).getAllByRole('button')[0] ?? settings, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Session settings' })).toBeNull();
    expect(handlers.onDismiss).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    renderSwitcher();
    fireEvent.keyDown(sheet(), { key: 'Escape' });
    expect(handlers.onDismiss).toHaveBeenCalled();
  });

  it('closes on a tap of the backdrop but not of the sheet', async () => {
    renderSwitcher();
    await userEvent.click(within(sheet()).getByText('api · In progress · 7/12 steps'));
    expect(handlers.onDismiss).not.toHaveBeenCalled();
    fireEvent.click(sheet());
    expect(handlers.onDismiss).toHaveBeenCalled();
  });

  it('closes when its grip is swiped down', () => {
    renderSwitcher();
    const grip = sheet().querySelector('.session-switcher-grip');
    if (grip === null) throw new Error('no grip');
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(grip, { clientY: 110, pointerId: 1 });
    expect(handlers.onDismiss).not.toHaveBeenCalled();
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(grip, { clientY: 200, pointerId: 1 });
    expect(handlers.onDismiss).toHaveBeenCalled();
  });

  it('puts the focus on the active session when it opens', () => {
    renderSwitcher();
    expect(document.activeElement).toBe(row('Dark theme, working'));
  });
});
