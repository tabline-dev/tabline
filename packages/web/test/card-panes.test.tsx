import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardPanes } from '../src/components/CardPanes.tsx';
import { defaultPaneLayout, phonePaneOf, withPhonePane } from '../src/workbench/pane-layout.ts';
import { paneLayoutSetting, phonePanesSetting } from '../src/workbench/settings.ts';
import { emulateScreenWidth } from './screen-width.ts';

const cardPane = () => screen.getByRole('region', { name: 'Card pane' });
const terminalPane = () => screen.getByRole('region', { name: 'Terminal pane', hidden: true });
const separator = () => screen.getByRole('separator', { name: 'Resize panes' });
const storedLayout = (): unknown =>
  JSON.parse(localStorage.getItem('tracker.paneLayout') ?? 'null');

function titleBarOf(pane: HTMLElement): HTMLElement {
  const bar = pane.querySelector<HTMLElement>('.pane-title-bar');
  if (bar === null) throw new Error('missing title bar');
  return bar;
}

function placePane(
  pane: HTMLElement,
  rect: { left: number; top: number; width: number; height: number },
) {
  const placed = new DOMRect(rect.left, rect.top, rect.width, rect.height);
  pane.getBoundingClientRect = () => placed;
}

function renderPanes() {
  render(
    <CardPanes
      cardId={7}
      cardPane={<p>card body</p>}
      terminalPane={(shown) => (
        <div data-testid="terminal-body" data-shown={String(shown)}>
          <input aria-label="terminal input" />
        </div>
      )}
    />,
  );
}

function renderPanesWithControls(onClick: () => void = vi.fn()) {
  render(
    <CardPanes
      cardId={7}
      cardPane={<p>card body</p>}
      terminalPane={() => <div data-testid="terminal-body" />}
      terminalControls={
        <button type="button" onClick={onClick}>
          Session settings
        </button>
      }
    />,
  );
}

const terminalShown = () => screen.getByTestId('terminal-body').dataset['shown'];

function dragTerminalOverCard(point: { clientX: number; clientY: number }) {
  placePane(cardPane(), { left: 0, top: 0, width: 400, height: 600 });
  const bar = titleBarOf(terminalPane());
  fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
  fireEvent.pointerMove(bar, { pointerId: 1, ...point });
  return bar;
}

describe('CardPanes', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('shows the card on the left of the terminal by default', () => {
    renderPanes();
    expect(within(cardPane()).getByText('card body')).toBeDefined();
    expect(within(terminalPane()).getByTestId('terminal-body')).toBeDefined();
    expect(separator().getAttribute('aria-orientation')).toBe('vertical');
    expect(separator().getAttribute('aria-valuenow')).toBe('40');
    expect(Number(cardPane().style.order)).toBeLessThan(Number(terminalPane().style.order));
  });

  it('moves the terminal below the card from its pane menu and remembers it', async () => {
    renderPanes();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Bottom' }));
    expect(separator().getAttribute('aria-orientation')).toBe('horizontal');
    expect(Number(cardPane().style.order)).toBeLessThan(Number(terminalPane().style.order));
    expect(storedLayout()).toMatchObject({ direction: 'column', first: 'card' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('shows the terminal controls in the Terminal pane title bar, outside its menu', async () => {
    const onClick = vi.fn();
    renderPanesWithControls(onClick);
    await userEvent.click(
      within(titleBarOf(terminalPane())).getByRole('button', { name: 'Session settings' }),
    );
    expect(onClick).toHaveBeenCalledOnce();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    expect(within(screen.getByRole('menu')).queryByText('Session settings')).toBeNull();
  });

  it('does not start dragging the pane when a field inside a title bar control is pressed', () => {
    render(
      <CardPanes
        cardId={7}
        cardPane={<p>card body</p>}
        terminalPane={() => <div />}
        terminalControls={<input type="checkbox" aria-label="Pause when usage reaches" />}
      />,
    );
    const field = screen.getByRole('checkbox', { name: 'Pause when usage reaches' });
    const allowed = fireEvent.pointerDown(field, { button: 0, pointerId: 1 });
    expect(allowed).toBe(true);
    expect(terminalPane().className).not.toContain('pane-dragged');
  });

  it('does not start dragging the pane when a title bar control is pressed', () => {
    renderPanesWithControls();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Session settings' }), {
      button: 0,
      pointerId: 1,
    });
    expect(terminalPane().className).not.toContain('pane-dragged');
  });

  it('closes the pane menu with Escape and returns focus to its button', async () => {
    renderPanes();
    const move = within(cardPane()).getByRole('button', { name: 'Card pane menu' });
    await userEvent.click(move);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Left' }));
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Right' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(move);
  });

  it('docks the dragged pane on the side of the other pane it is dropped on', () => {
    renderPanes();
    placePane(cardPane(), { left: 0, top: 0, width: 400, height: 600 });
    const bar = titleBarOf(terminalPane());
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 200, clientY: 560 });
    expect(cardPane().querySelector('[data-drop-side="bottom"]')).not.toBeNull();
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 200, clientY: 560 });
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
    expect(separator().getAttribute('aria-orientation')).toBe('horizontal');
    expect(Number(terminalPane().style.order)).toBeGreaterThan(Number(cardPane().style.order));
    expect(storedLayout()).toMatchObject({ direction: 'column', first: 'card', firstPercent: 40 });
  });

  it('puts the dragged pane first when dropped on the left half', () => {
    renderPanes();
    placePane(cardPane(), { left: 0, top: 0, width: 400, height: 600 });
    const bar = titleBarOf(terminalPane());
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    expect(Number(terminalPane().style.order)).toBeLessThan(Number(cardPane().style.order));
    expect(storedLayout()).toMatchObject({ direction: 'row', first: 'terminal', firstPercent: 60 });
  });

  it('cancels a drag dropped outside the other pane', () => {
    renderPanes();
    placePane(cardPane(), { left: 0, top: 0, width: 400, height: 600 });
    const bar = titleBarOf(terminalPane());
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 700, clientY: 300 });
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 700, clientY: 300 });
    expect(separator().getAttribute('aria-orientation')).toBe('vertical');
    expect(Number(cardPane().style.order)).toBeLessThan(Number(terminalPane().style.order));
  });

  it('cancels a drag on Escape', () => {
    renderPanes();
    placePane(cardPane(), { left: 0, top: 0, width: 400, height: 600 });
    const bar = titleBarOf(terminalPane());
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    expect(Number(cardPane().style.order)).toBeLessThan(Number(terminalPane().style.order));
  });

  it('does not start a drag from the title bar buttons', () => {
    renderPanes();
    placePane(cardPane(), { left: 0, top: 0, width: 400, height: 600 });
    const maximize = within(terminalPane()).getByRole('button', { name: 'Maximize Terminal pane' });
    fireEvent.pointerDown(maximize, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
    fireEvent.pointerMove(titleBarOf(terminalPane()), { pointerId: 1, clientX: 20, clientY: 300 });
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
  });

  it('tells the terminal pane whether it is shown', async () => {
    renderPanes();
    expect(terminalShown()).toBe('true');
    await userEvent.click(within(cardPane()).getByRole('button', { name: 'Maximize Card pane' }));
    expect(terminalShown()).toBe('false');
    await userEvent.click(within(cardPane()).getByRole('button', { name: 'Maximize Card pane' }));
    expect(terminalShown()).toBe('true');
  });

  it('maximizes the card and keeps the terminal mounted but hidden', async () => {
    renderPanes();
    const mounted = screen.getByTestId('terminal-body');
    const maximize = within(cardPane()).getByRole('button', { name: 'Maximize Card pane' });
    await userEvent.click(maximize);
    expect(maximize.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Terminal pane' })).toBeNull();
    expect(mounted.isConnected).toBe(true);
    expect(storedLayout()).toMatchObject({ maximized: 'card' });
    await userEvent.click(maximize);
    expect(maximize.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('region', { name: 'Terminal pane' })).toBeDefined();
    expect(screen.getByTestId('terminal-body')).toBe(mounted);
  });

  it('keeps the Escape that cancels a drag away from the focused terminal', () => {
    renderPanes();
    const input = screen.getByRole('textbox', { name: 'terminal input' });
    const seen = vi.fn();
    input.addEventListener('keydown', seen);
    input.focus();
    dragTerminalOverCard({ clientX: 20, clientY: 300 });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(seen).not.toHaveBeenCalled();
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('ends a drag when the title bar loses the pointer capture', () => {
    renderPanes();
    const bar = dragTerminalOverCard({ clientX: 20, clientY: 300 });
    fireEvent.lostPointerCapture(bar, { pointerId: 1 });
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
  });

  it('keeps the same terminal node through moves, drops, maximize and restore', async () => {
    renderPanes();
    const mounted = screen.getByTestId('terminal-body');
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Left' }));
    expect(screen.getByTestId('terminal-body')).toBe(mounted);
    const bar = dragTerminalOverCard({ clientX: 200, clientY: 580 });
    fireEvent.pointerUp(bar, { pointerId: 1, clientX: 200, clientY: 580 });
    expect(storedLayout()).toMatchObject({ direction: 'column', first: 'card' });
    expect(screen.getByTestId('terminal-body')).toBe(mounted);
    const maximize = within(terminalPane()).getByRole('button', { name: 'Maximize Terminal pane' });
    await userEvent.click(maximize);
    expect(screen.getByTestId('terminal-body')).toBe(mounted);
    await userEvent.click(maximize);
    expect(screen.getByTestId('terminal-body')).toBe(mounted);
    expect(mounted.isConnected).toBe(true);
  });

  it('maximizes the terminal and unmounts the card', async () => {
    renderPanes();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Maximize Terminal pane' }),
    );
    expect(screen.queryByText('card body')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('restores a stored layout', () => {
    localStorage.setItem(
      'tracker.paneLayout',
      JSON.stringify({ direction: 'column', first: 'terminal', firstPercent: 70, maximized: null }),
    );
    renderPanes();
    expect(separator().getAttribute('aria-orientation')).toBe('horizontal');
    expect(separator().getAttribute('aria-valuenow')).toBe('70');
    expect(Number(terminalPane().style.order)).toBeLessThan(Number(cardPane().style.order));
  });

  it('resizes with the separator and resets the card to 40 percent on double click', () => {
    localStorage.setItem(
      'tracker.paneLayout',
      JSON.stringify({ direction: 'row', first: 'terminal', firstPercent: 50, maximized: null }),
    );
    renderPanes();
    fireEvent.keyDown(separator(), { key: 'ArrowRight' });
    expect(storedLayout()).toMatchObject({ firstPercent: 55 });
    fireEvent.doubleClick(separator());
    expect(storedLayout()).toMatchObject({ firstPercent: 60 });
    expect(separator().getAttribute('aria-valuenow')).toBe('60');
  });

  it('writes the pane split once a drag ends, not while it moves', () => {
    renderPanes();
    const container = separator().parentElement;
    if (container === null) throw new Error('no pane container');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
    fireEvent.pointerDown(separator(), { button: 0, pointerId: 1, clientX: 400, clientY: 10 });
    fireEvent.pointerMove(separator(), { pointerId: 1, clientX: 500, clientY: 10 });
    expect(separator().getAttribute('aria-valuenow')).toBe('50');
    expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
    fireEvent.pointerUp(separator(), { pointerId: 1, clientX: 600, clientY: 10 });
    expect(storedLayout()).toMatchObject({ firstPercent: 60 });
  });

  it('takes up a stored layout after a splitter drag was cancelled', () => {
    renderPanes();
    const container = separator().parentElement;
    if (container === null) throw new Error('no pane container');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
    fireEvent.pointerDown(separator(), { button: 0, pointerId: 1, clientX: 400, clientY: 10 });
    fireEvent.pointerMove(separator(), { pointerId: 1, clientX: 500, clientY: 10 });
    fireEvent.pointerCancel(separator(), { pointerId: 1 });
    act(() => {
      paneLayoutSetting.write({ ...defaultPaneLayout, firstPercent: 30 });
    });
    expect(separator().getAttribute('aria-valuenow')).toBe('30');
  });

  describe('on a narrow screen', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('stacks the panes in a column without changing the stored layout', () => {
      localStorage.setItem(
        'tracker.paneLayout',
        JSON.stringify({ direction: 'row', first: 'terminal', firstPercent: 55, maximized: null }),
      );
      emulateScreenWidth(800);
      renderPanes();
      expect(separator().getAttribute('aria-orientation')).toBe('horizontal');
      expect(storedLayout()).toEqual({
        direction: 'row',
        first: 'terminal',
        firstPercent: 55,
        maximized: null,
      });
    });

    it('still shows the terminal controls in the title bar, without a pane menu', () => {
      emulateScreenWidth(800);
      renderPanesWithControls();
      expect(screen.getByRole('button', { name: 'Session settings' })).toBeDefined();
      expect(
        within(terminalPane()).queryByRole('button', { name: 'Terminal pane menu' }),
      ).toBeNull();
    });

    it('offers no pane menu and no dragging by the title bar', () => {
      emulateScreenWidth(800);
      renderPanes();
      expect(within(cardPane()).queryByRole('button', { name: 'Card pane menu' })).toBeNull();
      expect(
        within(terminalPane()).queryByRole('button', { name: 'Terminal pane menu' }),
      ).toBeNull();
      dragTerminalOverCard({ clientX: 200, clientY: 20 });
      expect(cardPane().querySelector('[data-drop-side]')).toBeNull();
    });

    it('resizes and maximizes the stacked panes without writing the stored layout', async () => {
      const stored = JSON.stringify({
        direction: 'row',
        first: 'card',
        firstPercent: 40,
        maximized: null,
      });
      localStorage.setItem('tracker.paneLayout', stored);
      emulateScreenWidth(800);
      renderPanes();
      fireEvent.keyDown(separator(), { key: 'ArrowDown' });
      expect(separator().getAttribute('aria-valuenow')).toBe('45');
      await userEvent.click(within(cardPane()).getByRole('button', { name: 'Maximize Card pane' }));
      expect(screen.queryByRole('region', { name: 'Terminal pane' })).toBeNull();
      expect(localStorage.getItem('tracker.paneLayout')).toBe(stored);
    });

    it('returns to the stored layout when the window widens', () => {
      emulateScreenWidth(800);
      renderPanes();
      fireEvent.keyDown(separator(), { key: 'ArrowDown' });
      act(() => {
        emulateScreenWidth(1200);
      });
      expect(separator().getAttribute('aria-orientation')).toBe('vertical');
      expect(separator().getAttribute('aria-valuenow')).toBe('40');
    });

    it('keeps the stored row layout on a wide screen', () => {
      emulateScreenWidth(1200);
      renderPanes();
      expect(separator().getAttribute('aria-orientation')).toBe('vertical');
    });
  });

  describe('on a phone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const paneSwitch = (name: string) =>
      within(screen.getByRole('group', { name: 'Shown pane' })).getByRole('button', { name });

    it('shows the card pane alone at first, with a Card and Terminal switch', () => {
      emulateScreenWidth(390);
      renderPanes();
      expect(paneSwitch('Card').getAttribute('aria-pressed')).toBe('true');
      expect(paneSwitch('Terminal').getAttribute('aria-pressed')).toBe('false');
      expect(cardPane().hidden).toBe(false);
      expect(screen.queryByRole('region', { name: 'Terminal pane' })).toBeNull();
      expect(terminalShown()).toBe('false');
      expect(screen.queryByRole('separator')).toBeNull();
    });

    it('switches to the terminal alone and back without writing the stored layout', async () => {
      const stored = JSON.stringify({
        direction: 'row',
        first: 'card',
        firstPercent: 40,
        maximized: null,
      });
      localStorage.setItem('tracker.paneLayout', stored);
      emulateScreenWidth(390);
      renderPanes();
      await userEvent.click(paneSwitch('Terminal'));
      expect(terminalShown()).toBe('true');
      expect(screen.queryByRole('region', { name: 'Card pane' })).toBeNull();
      expect(paneSwitch('Terminal').getAttribute('aria-pressed')).toBe('true');
      await userEvent.click(paneSwitch('Card'));
      expect(terminalShown()).toBe('false');
      expect(localStorage.getItem('tracker.paneLayout')).toBe(stored);
    });

    it('offers no maximize and no pane menu, since one pane always fills the screen', () => {
      emulateScreenWidth(390);
      renderPanes();
      expect(within(cardPane()).queryByRole('button', { name: 'Maximize Card pane' })).toBeNull();
      expect(within(cardPane()).queryByRole('button', { name: 'Card pane menu' })).toBeNull();
    });

    it('moves the terminal controls into the switch row while the terminal shows, dropping its title bar', async () => {
      emulateScreenWidth(390);
      renderPanesWithControls();
      expect(screen.queryByRole('button', { name: 'Session settings' })).toBeNull();
      await userEvent.click(paneSwitch('Terminal'));
      const row = screen.getByRole('group', { name: 'Shown pane' }).parentElement;
      if (row === null) throw new Error('no switch row');
      expect(within(row).getByRole('button', { name: 'Session settings' })).toBeDefined();
      expect(screen.getAllByRole('button', { name: 'Session settings' })).toHaveLength(1);
      expect(terminalPane().querySelector('.pane-title-bar')).toBeNull();
    });

    it('shows the pane last chosen for this card first', () => {
      phonePanesSetting.write(withPhonePane(withPhonePane([], 7, 'terminal'), 8, 'card'));
      emulateScreenWidth(390);
      renderPanes();
      expect(paneSwitch('Terminal').getAttribute('aria-pressed')).toBe('true');
      expect(terminalShown()).toBe('true');
    });

    it('remembers the chosen pane for this card only', async () => {
      phonePanesSetting.write(withPhonePane([], 8, 'card'));
      emulateScreenWidth(390);
      renderPanes();
      await userEvent.click(paneSwitch('Terminal'));
      expect(phonePaneOf(phonePanesSetting.read(), 7)).toBe('terminal');
      expect(phonePaneOf(phonePanesSetting.read(), 8)).toBe('card');
    });

    it('brings the split back when the screen widens', () => {
      emulateScreenWidth(390);
      renderPanes();
      act(() => {
        emulateScreenWidth(1200);
      });
      expect(screen.queryByRole('group', { name: 'Shown pane' })).toBeNull();
      expect(separator().getAttribute('aria-orientation')).toBe('vertical');
    });
  });

  it('takes up a layout reset written elsewhere without a reload', async () => {
    renderPanes();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Top' }));
    expect(Number(terminalPane().style.order)).toBeLessThan(Number(cardPane().style.order));
    act(() => {
      paneLayoutSetting.write(defaultPaneLayout);
    });
    expect(separator().getAttribute('aria-orientation')).toBe('vertical');
    expect(Number(cardPane().style.order)).toBeLessThan(Number(terminalPane().style.order));
  });
});
