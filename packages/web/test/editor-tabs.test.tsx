import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type EditorTab, EditorTabs } from '../src/components/EditorTabs.tsx';

const tabs: readonly EditorTab[] = [
  { cardId: 1, title: 'Rate limiter', projectName: 'api', group: 'needs-you' },
  { cardId: 2, title: 'Dark theme', projectName: 'web', group: 'working' },
  { cardId: 3, title: '#3', projectName: null, group: null },
];

function renderTabs(activeCardId: number | null = 2) {
  const onActivate = vi.fn();
  const onClose = vi.fn();
  const onOpenPicker = vi.fn();
  render(
    <EditorTabs
      tabs={tabs}
      activeCardId={activeCardId}
      panelId="card-editor"
      onActivate={onActivate}
      onClose={onClose}
      onOpenPicker={onOpenPicker}
    />,
  );
  return { onActivate, onClose, onOpenPicker };
}

describe('EditorTabs', () => {
  it('scrolls the active tab into view', () => {
    const scrolled = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: HTMLElement) {
        scrolled(this.id);
      },
    });
    renderTabs(3);
    expect(scrolled).toHaveBeenLastCalledWith('editor-tab-3');
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  });

  it('lists one tab per open card with the active one selected', () => {
    renderTabs();
    expect(screen.getByRole('tablist', { name: 'Open cards' })).toBeDefined();
    const shown = screen.getAllByRole('tab');
    expect(shown.map((tab) => tab.querySelector('.editor-tab-label')?.textContent)).toEqual([
      'Rate limiter',
      'Dark theme',
      '#3',
    ]);
    expect(shown.map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(shown.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
    expect(shown[1]?.getAttribute('aria-controls')).toBe('card-editor');
  });

  it('names the project of a tab in its tooltip', () => {
    renderTabs();
    expect(screen.getByRole('tab', { name: 'Rate limiter, needs you' }).title).toBe('api');
  });

  it('marks each tab with the session indicator of its group and names the state', () => {
    renderTabs();
    const tab = screen.getByRole('tab', { name: 'Rate limiter, needs you' });
    expect(tab.querySelector('.indicator-breathing')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Dark theme, working' })).toBeDefined();
    expect(screen.getByRole('tab', { name: '#3' })).toBeDefined();
  });

  it('activates a tab on click', async () => {
    const { onActivate } = renderTabs();
    await userEvent.click(screen.getByRole('tab', { name: 'Rate limiter, needs you' }));
    expect(onActivate).toHaveBeenCalledWith(1);
  });

  it('closes a tab with its × button', async () => {
    const { onClose, onActivate } = renderTabs();
    await userEvent.click(screen.getByRole('button', { name: 'Close Rate limiter' }));
    expect(onClose).toHaveBeenCalledWith(1);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('closes a tab on middle click', () => {
    const { onClose } = renderTabs();
    fireEvent(
      screen.getByRole('tab', { name: 'Dark theme, working' }),
      new MouseEvent('auxclick', { bubbles: true, button: 1 }),
    );
    expect(onClose).toHaveBeenCalledWith(2);
  });

  it('ignores other auxiliary clicks', () => {
    const { onClose } = renderTabs();
    fireEvent(
      screen.getByRole('tab', { name: 'Dark theme, working' }),
      new MouseEvent('auxclick', { bubbles: true, button: 2 }),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('moves between tabs with the arrow, Home and End keys', () => {
    const { onActivate } = renderTabs();
    const active = screen.getByRole('tab', { name: 'Dark theme, working' });
    fireEvent.keyDown(active, { key: 'ArrowRight' });
    fireEvent.keyDown(active, { key: 'ArrowLeft' });
    fireEvent.keyDown(active, { key: 'Home' });
    fireEvent.keyDown(active, { key: 'End' });
    expect(onActivate.mock.calls).toEqual([[3], [1], [1], [3]]);
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '#3' }));
  });

  it('wraps around at either end', () => {
    const { onActivate } = renderTabs(3);
    fireEvent.keyDown(screen.getByRole('tab', { name: '#3' }), { key: 'ArrowRight' });
    expect(onActivate).toHaveBeenCalledWith(1);
  });

  it('shows a placeholder until the title of a tab is known', () => {
    render(
      <EditorTabs
        tabs={[{ cardId: 4, title: null, projectName: null, group: null }]}
        activeCardId={4}
        panelId="card-editor"
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onOpenPicker={vi.fn()}
      />,
    );
    const tab = screen.getByRole('tab', { name: '#4' });
    expect(tab.querySelector('.editor-tab-label')?.textContent).toBe('…');
    expect(screen.getByRole('button', { name: 'Close #4' })).toBeDefined();
  });

  it('opens the card picker from the + button after the last tab', async () => {
    const { onOpenPicker } = renderTabs();
    const plus = screen.getByRole('button', { name: 'Open a card' });
    expect(plus.getAttribute('aria-keyshortcuts')).toBe('Control+K');
    expect(plus.compareDocumentPosition(screen.getByRole('tab', { name: '#3' }))).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    );
    expect(screen.getByRole('tablist').contains(plus)).toBe(false);
    await userEvent.click(plus);
    expect(onOpenPicker).toHaveBeenCalledOnce();
  });

  it('offers the + button without a tab list when no card is open', () => {
    render(
      <EditorTabs
        tabs={[]}
        activeCardId={null}
        panelId="card-editor"
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onOpenPicker={vi.fn()}
      />,
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open a card' })).toBeDefined();
  });
});
