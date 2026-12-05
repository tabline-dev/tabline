import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type EditorTab, EditorTabs } from '../src/components/EditorTabs.tsx';
import { summaryOf } from './card-summaries.ts';

const tabs: readonly EditorTab[] = [
  {
    cardId: 1,
    title: 'Rate limiter',
    projectName: 'api',
    group: 'needs-you',
    summary: null,
  },
  {
    cardId: 2,
    title: 'Dark theme',
    projectName: 'web',
    group: 'working',
    summary: null,
  },
  { cardId: 3, title: '#3', projectName: null, group: null, summary: null },
];

function renderTabs(activeCardId: number | null = 2) {
  const onActivate = vi.fn();
  const onClose = vi.fn();
  const onAddSession = vi.fn();
  const onMove = vi.fn();
  render(
    <EditorTabs
      tabs={tabs}
      activeCardId={activeCardId}
      panelId="card-editor"
      onActivate={onActivate}
      onClose={onClose}
      onAddSession={onAddSession}
      onMove={onMove}
      onSessionRefusal={vi.fn()}
    />,
  );
  return { onActivate, onClose, onAddSession, onMove };
}

describe('EditorTabs', () => {
  it('scrolls the active tab into view', () => {
    const scrolled = vi.fn();
    const scrollIntoView = vi
      .spyOn(Element.prototype, 'scrollIntoView')
      .mockImplementation(function (this: Element) {
        scrolled(this.id);
      });
    renderTabs(3);
    expect(scrolled).toHaveBeenLastCalledWith('editor-tab-3');
    scrollIntoView.mockRestore();
  });

  it('names the project of a tab in its tooltip', () => {
    render(
      <EditorTabs
        tabs={[
          { cardId: 5, title: 'Site work', projectName: 'site', group: null, summary: null },
          { cardId: 6, title: 'Loose', projectName: null, group: null, summary: null },
        ]}
        activeCardId={6}
        panelId="card-editor"
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onAddSession={vi.fn()}
        onMove={vi.fn()}
        onSessionRefusal={vi.fn()}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Site work' }).title).toBe('site');
    expect(screen.getByRole('tab', { name: 'Loose' }).hasAttribute('title')).toBe(false);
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

  it('shows the icon of the session before the tab name and keeps the name as the tab name', () => {
    render(
      <EditorTabs
        tabs={[
          {
            cardId: 1,
            title: 'Rate limiter',
            projectName: 'api',
            group: 'working',
            summary: summaryOf(1, { title: 'Rate limiter', sessionState: 'working', icon: '🧪' }),
          },
        ]}
        activeCardId={1}
        panelId="card-editor"
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onAddSession={vi.fn()}
        onMove={vi.fn()}
        onSessionRefusal={vi.fn()}
      />,
    );
    const tab = screen.getByRole('tab', { name: 'Rate limiter, working' });
    const icon = tab.querySelector('.session-icon');
    expect(icon?.textContent).toBe('🧪');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.nextElementSibling?.className).toBe('editor-tab-label');
  });

  it('shows no icon on a tab whose session has none', () => {
    renderTabs();
    expect(document.querySelector('.session-icon')).toBeNull();
  });

  it('marks each tab with the session indicator of its group and names the state', () => {
    renderTabs();
    const tab = screen.getByRole('tab', { name: 'Rate limiter, needs you' });
    expect(tab.querySelector('.indicator-asking')).not.toBeNull();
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

  it('leaves the arrow keys with Alt and Shift to the tab move shortcut', () => {
    const { onActivate } = renderTabs();
    const tab = screen.getByRole('tab', { name: 'Dark theme, working' });
    fireEvent.keyDown(tab, { key: 'ArrowRight', altKey: true, shiftKey: true });
    fireEvent.keyDown(tab, { key: 'ArrowLeft', ctrlKey: true });
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('ignores an arrow key the page already handled', () => {
    const { onActivate } = renderTabs();
    const handled = (event: KeyboardEvent) => {
      event.preventDefault();
    };
    window.addEventListener('keydown', handled, true);
    try {
      fireEvent.keyDown(screen.getByRole('tab', { name: 'Dark theme, working' }), {
        key: 'ArrowRight',
      });
    } finally {
      window.removeEventListener('keydown', handled, true);
    }
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('wraps around at either end', () => {
    const { onActivate } = renderTabs(3);
    fireEvent.keyDown(screen.getByRole('tab', { name: '#3' }), { key: 'ArrowRight' });
    expect(onActivate).toHaveBeenCalledWith(1);
  });

  it('shows a placeholder until the title of a tab is known', () => {
    render(
      <EditorTabs
        tabs={[
          {
            cardId: 4,
            title: null,
            projectName: null,
            group: null,
            summary: null,
          },
        ]}
        activeCardId={4}
        panelId="card-editor"
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onAddSession={vi.fn()}
        onMove={vi.fn()}
        onSessionRefusal={vi.fn()}
      />,
    );
    const tab = screen.getByRole('tab', { name: '#4' });
    expect(tab.querySelector('.editor-tab-label')?.textContent).toBe('…');
    expect(screen.getByRole('button', { name: 'Close #4' })).toBeDefined();
  });

  it('opens the session list from the + button after the last tab', async () => {
    const { onAddSession } = renderTabs();
    const plus = screen.getByRole('button', { name: 'Add a session' });
    expect(plus.getAttribute('aria-keyshortcuts')).toBeNull();
    expect(plus.compareDocumentPosition(screen.getByRole('tab', { name: '#3' }))).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    );
    expect(screen.getByRole('tablist').contains(plus)).toBe(false);
    await userEvent.click(plus);
    expect(onAddSession).toHaveBeenCalledOnce();
  });

  it('offers the + button without a tab list when no card is open', () => {
    render(
      <EditorTabs
        tabs={[]}
        activeCardId={null}
        panelId="card-editor"
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onAddSession={vi.fn()}
        onMove={vi.fn()}
        onSessionRefusal={vi.fn()}
      />,
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a session' })).toBeDefined();
  });
});

describe('EditorTabs dragging', () => {
  const tabNamed = (name: string) => screen.getByRole('tab', { name });
  const handleOf = (name: string) => {
    const handle = tabNamed(name).parentElement;
    if (handle === null) throw new Error(`no tab ${name}`);
    return handle;
  };
  const placeTabs = () => {
    const names = ['Rate limiter, needs you', 'Dark theme, working', '#3'];
    names.forEach((name, index) => {
      handleOf(name).getBoundingClientRect = () => new DOMRect(index * 100, 0, 100, 30);
    });
  };
  const marker = () => document.querySelector('.tab-insertion-marker');
  const startDrag = (name: string, fromX: number, toX: number) => {
    placeTabs();
    const handle = handleOf(name);
    fireEvent.pointerDown(tabNamed(name), { button: 0, pointerId: 1, clientX: fromX, clientY: 10 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: toX, clientY: 12 });
    return handle;
  };

  it('moves a dragged tab to the gap where it is dropped, showing the gap meanwhile', () => {
    const { onMove } = renderTabs();
    const handle = startDrag('Rate limiter, needs you', 50, 260);
    expect(marker()).not.toBeNull();
    expect(marker()?.previousElementSibling).toBe(handleOf('#3'));
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260, clientY: 12 });
    expect(onMove).toHaveBeenCalledWith(1, 2);
    expect(marker()).toBeNull();
  });

  it('moves a tab to the front when dropped before the first tab', () => {
    const { onMove } = renderTabs();
    const handle = startDrag('#3', 250, 20);
    expect(marker()?.nextElementSibling).toBe(handleOf('Rate limiter, needs you'));
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 20, clientY: 12 });
    expect(onMove).toHaveBeenCalledWith(3, 0);
  });

  it('shows no gap and moves nothing when dropped where the tab already is', () => {
    const { onMove } = renderTabs();
    const handle = startDrag('Dark theme, working', 150, 170);
    expect(marker()).toBeNull();
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 170, clientY: 12 });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('starts a drag only once the pointer has moved 4 pixels', () => {
    const { onMove } = renderTabs();
    const handle = startDrag('Rate limiter, needs you', 50, 53);
    expect(handle.classList.contains('editor-tab-dragged')).toBe(false);
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 260, clientY: 10 });
    expect(handle.classList.contains('editor-tab-dragged')).toBe(true);
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260, clientY: 10 });
    expect(onMove).toHaveBeenCalledWith(1, 2);
  });

  it('treats a movement under 4 pixels as a click', () => {
    const { onMove, onActivate } = renderTabs();
    const handle = startDrag('Rate limiter, needs you', 50, 53);
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 53, clientY: 10 });
    fireEvent.click(tabNamed('Rate limiter, needs you'));
    expect(onMove).not.toHaveBeenCalled();
    expect(onActivate).toHaveBeenCalledWith(1);
  });

  it('captures the pointer only once a press moves 4 pixels, so a plain click reaches the tab', () => {
    const captured = vi.spyOn(Element.prototype, 'setPointerCapture');
    try {
      renderTabs();
      placeTabs();
      const handle = handleOf('Rate limiter, needs you');
      fireEvent.pointerDown(tabNamed('Rate limiter, needs you'), {
        button: 0,
        pointerId: 1,
        clientX: 50,
        clientY: 10,
      });
      fireEvent.pointerMove(handle, { pointerId: 1, clientX: 52, clientY: 10 });
      expect(captured).not.toHaveBeenCalled();
      fireEvent.pointerMove(handle, { pointerId: 1, clientX: 70, clientY: 10 });
      expect(captured).toHaveBeenCalledWith(1);
    } finally {
      captured.mockRestore();
    }
  });

  it('draws the strip again only when the gap under the pointer changes', () => {
    let commits = 0;
    render(
      <Profiler
        id="tabs"
        onRender={() => {
          commits += 1;
        }}
      >
        <EditorTabs
          tabs={tabs}
          activeCardId={2}
          panelId="card-editor"
          onActivate={vi.fn()}
          onClose={vi.fn()}
          onAddSession={vi.fn()}
          onMove={vi.fn()}
          onSessionRefusal={vi.fn()}
        />
      </Profiler>,
    );
    const handle = startDrag('Rate limiter, needs you', 50, 260);
    const afterDragStarted = commits;
    for (const x of [262, 265, 270, 280]) {
      fireEvent.pointerMove(handle, { pointerId: 1, clientX: x, clientY: 12 });
    }
    expect(commits).toBe(afterDragStarted);
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 120, clientY: 12 });
    expect(commits).toBe(afterDragStarted + 1);
  });

  it('cancels a drag with Escape and keeps that Escape from the page', () => {
    const { onMove } = renderTabs();
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    try {
      const handle = startDrag('Rate limiter, needs you', 50, 260);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(seen).not.toHaveBeenCalled();
      expect(marker()).toBeNull();
      fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260, clientY: 12 });
      expect(onMove).not.toHaveBeenCalled();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(seen).toHaveBeenCalledOnce();
    } finally {
      document.removeEventListener('keydown', seen);
    }
  });

  it('ends a drag when the tab loses the pointer capture', () => {
    const { onMove } = renderTabs();
    const handle = startDrag('Rate limiter, needs you', 50, 260);
    fireEvent.lostPointerCapture(handle, { pointerId: 1 });
    expect(marker()).toBeNull();
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260, clientY: 12 });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('drags with the primary button only, so a middle click still closes the tab', () => {
    const { onMove, onClose } = renderTabs();
    placeTabs();
    const handle = handleOf('Dark theme, working');
    fireEvent.pointerDown(tabNamed('Dark theme, working'), {
      button: 1,
      pointerId: 1,
      clientX: 150,
      clientY: 10,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 20, clientY: 10 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 20, clientY: 10 });
    fireEvent(
      tabNamed('Dark theme, working'),
      new MouseEvent('auxclick', { bubbles: true, button: 1 }),
    );
    expect(onMove).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(2);
  });

  it('starts no drag from the close button', () => {
    const { onMove } = renderTabs();
    placeTabs();
    const handle = handleOf('Rate limiter, needs you');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Close Rate limiter' }), {
      button: 0,
      pointerId: 1,
      clientX: 90,
      clientY: 10,
    });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 260, clientY: 10 });
    expect(marker()).toBeNull();
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260, clientY: 10 });
    expect(onMove).not.toHaveBeenCalled();
  });
});
