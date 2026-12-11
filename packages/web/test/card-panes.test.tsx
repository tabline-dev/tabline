import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityBar } from '../src/components/ActivityBar.tsx';
import { CardPanes } from '../src/components/CardPanes.tsx';
import {
  defaultPaneLayout,
  type PaneLayout,
  phonePaneOf,
  resizedLayout,
  withPhonePane,
} from '../src/workbench/pane-layout.ts';
import { paneLayoutSetting, phonePanesSetting } from '../src/workbench/settings.ts';
import { emulateScreenWidth } from './screen-width.ts';

const planPane = () => screen.getByRole('region', { name: 'Plan pane', hidden: true });
const notesPane = () => screen.getByRole('region', { name: 'Notes pane', hidden: true });
const filesPane = () => screen.getByRole('region', { name: 'Files pane', hidden: true });
const terminalPane = () => screen.getByRole('region', { name: 'Terminal pane', hidden: true });
const mainSplitter = () =>
  screen.getByRole('separator', { name: 'Resize Plan, Notes and Files against Terminal' });
const cardNotesSplitter = () =>
  screen.getByRole('separator', { name: 'Resize Plan against Notes and Files' });
const storedLayout = (): unknown =>
  JSON.parse(localStorage.getItem('tracker.paneLayout') ?? 'null');

function regionOf(pane: HTMLElement) {
  const { left, top, width, height } = pane.style;
  return { left, top, width, height };
}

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

function placeDefaultPanes() {
  placePane(planPane(), { left: 0, top: 0, width: 400, height: 420 });
  placePane(notesPane(), { left: 0, top: 420, width: 400, height: 180 });
  placePane(terminalPane(), { left: 400, top: 0, width: 600, height: 600 });
}

function renderPanes() {
  render(
    <CardPanes
      cardId={7}
      cardPane={<p>card body</p>}
      phoneHeading={<span>card heading</span>}
      phonePlanHeading={<span>card details</span>}
      planTools={
        <>
          <button type="button" aria-label="Plan tool">
            tool
          </button>
          <input aria-label="Plan field" />
        </>
      }
      notesPane={<p>notes body</p>}
      filesPane={<p>files body</p>}
      terminalPane={(shown) => (
        <div data-testid="terminal-body" data-shown={String(shown)}>
          <input aria-label="terminal input" />
        </div>
      )}
    />,
  );
}

const terminalShown = () => screen.getByTestId('terminal-body').dataset['shown'];

function startDrag(pane: HTMLElement, point: { clientX: number; clientY: number }) {
  placeDefaultPanes();
  const bar = titleBarOf(pane);
  fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(bar, { pointerId: 1, ...point });
  return bar;
}

function dropAt(bar: HTMLElement, point: { clientX: number; clientY: number }) {
  fireEvent.pointerUp(bar, { pointerId: 1, ...point });
}

function storeLayout(layout: PaneLayout) {
  localStorage.setItem('tracker.paneLayout', JSON.stringify(layout));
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

  it('shows the card above the notes and files on the left and the terminal on the right by default', () => {
    renderPanes();
    expect(within(planPane()).getByText('card body')).toBeDefined();
    expect(within(notesPane()).getByText('notes body')).toBeDefined();
    expect(regionOf(planPane())).toEqual({ left: '0%', top: '0%', width: '40%', height: '70%' });
    expect(regionOf(notesPane())).toEqual({ left: '0%', top: '70%', width: '20%', height: '30%' });
    expect(regionOf(filesPane())).toEqual({ left: '20%', top: '70%', width: '20%', height: '30%' });
    expect(within(filesPane()).getByText('files body')).toBeDefined();
    expect(regionOf(terminalPane())).toEqual({
      left: '40%',
      top: '0%',
      width: '60%',
      height: '100%',
    });
    expect(mainSplitter().getAttribute('aria-orientation')).toBe('vertical');
    expect(mainSplitter().getAttribute('aria-valuenow')).toBe('40');
    expect(cardNotesSplitter().getAttribute('aria-orientation')).toBe('horizontal');
    expect(cardNotesSplitter().getAttribute('aria-valuenow')).toBe('70');
  });

  it('docks a pane along the chosen side of the board from its pane menu and remembers it', async () => {
    renderPanes();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Bottom' }));
    expect(regionOf(terminalPane())).toMatchObject({ top: '50%', width: '100%', height: '50%' });
    expect(storedLayout()).toMatchObject({
      tree: { direction: 'column', second: 'terminal' },
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the pane menu with Escape and returns focus to its button', async () => {
    renderPanes();
    const move = within(planPane()).getByRole('button', { name: 'Plan pane menu' });
    await userEvent.click(move);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Left' }));
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Right' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(move);
  });

  it('splits the pane the dragged pane is dropped on, on the side it is dropped', () => {
    renderPanes();
    const bar = startDrag(notesPane(), { clientX: 980, clientY: 300 });
    expect(terminalPane().querySelector('[data-drop-side="right"]')).not.toBeNull();
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
    dropAt(bar, { clientX: 980, clientY: 300 });
    expect(terminalPane().querySelector('[data-drop-side]')).toBeNull();
    expect(storedLayout()).toEqual({
      tree: {
        direction: 'row',
        firstPercent: 40,
        first: { direction: 'column', firstPercent: 70, first: 'card', second: 'files' },
        second: { direction: 'row', firstPercent: 50, first: 'terminal', second: 'notes' },
      },
      maximized: null,
    });
    expect(regionOf(planPane())).toEqual({ left: '0%', top: '0%', width: '40%', height: '70%' });
    expect(regionOf(notesPane())).toMatchObject({ left: '70%', width: '30%' });
  });

  it('puts the dragged pane above the pane it is dropped on near its top edge', () => {
    renderPanes();
    const bar = startDrag(terminalPane(), { clientX: 200, clientY: 10 });
    dropAt(bar, { clientX: 200, clientY: 10 });
    expect(storedLayout()).toMatchObject({
      tree: {
        direction: 'column',
        first: { first: 'terminal', second: 'card' },
        second: { first: 'notes', second: 'files' },
      },
    });
  });

  it('cancels a drag dropped outside the other panes', () => {
    renderPanes();
    const bar = startDrag(terminalPane(), { clientX: 20, clientY: 300 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 1500, clientY: 300 });
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
    dropAt(bar, { clientX: 1500, clientY: 300 });
    expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
  });

  it('cancels a drag on Escape', () => {
    renderPanes();
    const bar = startDrag(terminalPane(), { clientX: 20, clientY: 300 });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
    dropAt(bar, { clientX: 20, clientY: 300 });
    expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
  });

  it('does not start a drag from the title bar buttons', () => {
    renderPanes();
    placeDefaultPanes();
    const maximize = within(terminalPane()).getByRole('button', { name: 'Maximize Terminal pane' });
    fireEvent.pointerDown(maximize, { button: 0, pointerId: 1, clientX: 600, clientY: 10 });
    fireEvent.pointerMove(titleBarOf(terminalPane()), { pointerId: 1, clientX: 20, clientY: 300 });
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
  });

  it('does not start a drag from a text field in the title bar', () => {
    renderPanes();
    placeDefaultPanes();
    const field = within(planPane()).getByRole('textbox', { name: 'Plan field' });
    fireEvent.pointerDown(field, { button: 0, pointerId: 1, clientX: 100, clientY: 10 });
    fireEvent.pointerMove(titleBarOf(planPane()), { pointerId: 1, clientX: 900, clientY: 300 });
    expect(terminalPane().querySelector('[data-drop-side]')).toBeNull();
  });

  it('tells the terminal pane whether it is shown', async () => {
    renderPanes();
    expect(terminalShown()).toBe('true');
    const maximizeNotes = within(notesPane()).getByRole('button', { name: 'Maximize Notes pane' });
    await userEvent.click(maximizeNotes);
    expect(terminalShown()).toBe('false');
    await userEvent.click(maximizeNotes);
    expect(terminalShown()).toBe('true');
  });

  it('maximizes the card to the whole area and keeps the terminal and notes mounted but hidden', async () => {
    renderPanes();
    const mounted = screen.getByTestId('terminal-body');
    const maximize = within(planPane()).getByRole('button', { name: 'Maximize Plan pane' });
    await userEvent.click(maximize);
    expect(maximize.getAttribute('aria-pressed')).toBe('true');
    expect(regionOf(planPane())).toEqual({ left: '0%', top: '0%', width: '100%', height: '100%' });
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Terminal pane' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Notes pane' })).toBeNull();
    expect(screen.getByText('notes body', { selector: 'p' })).toBeDefined();
    expect(mounted.isConnected).toBe(true);
    expect(storedLayout()).toMatchObject({ maximized: 'card' });
    await userEvent.click(maximize);
    expect(maximize.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('region', { name: 'Terminal pane' })).toBeDefined();
    expect(screen.getByTestId('terminal-body')).toBe(mounted);
  });

  it('maximizes the terminal and unmounts the card', async () => {
    renderPanes();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Maximize Terminal pane' }),
    );
    expect(screen.queryByText('card body')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('keeps the Escape that cancels a drag away from the focused terminal', () => {
    renderPanes();
    const input = screen.getByRole('textbox', { name: 'terminal input' });
    const seen = vi.fn();
    input.addEventListener('keydown', seen);
    input.focus();
    startDrag(terminalPane(), { clientX: 20, clientY: 300 });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(seen).not.toHaveBeenCalled();
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('ends a drag when the title bar loses the pointer capture', () => {
    renderPanes();
    const bar = startDrag(terminalPane(), { clientX: 20, clientY: 300 });
    fireEvent.lostPointerCapture(bar, { pointerId: 1 });
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
    fireEvent.pointerMove(bar, { pointerId: 1, clientX: 20, clientY: 300 });
    expect(planPane().querySelector('[data-drop-side]')).toBeNull();
  });

  it('keeps the same terminal and notes nodes through moves, drops, maximize and restore', async () => {
    renderPanes();
    const terminal = screen.getByTestId('terminal-body');
    const notes = screen.getByText('notes body');
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Left' }));
    const bar = startDrag(notesPane(), { clientX: 980, clientY: 300 });
    dropAt(bar, { clientX: 980, clientY: 300 });
    const maximize = within(terminalPane()).getByRole('button', { name: 'Maximize Terminal pane' });
    await userEvent.click(maximize);
    await userEvent.click(maximize);
    expect(screen.getByTestId('terminal-body')).toBe(terminal);
    expect(screen.getByText('notes body')).toBe(notes);
    expect(terminal.isConnected).toBe(true);
  });

  it('restores a stored layout', () => {
    storeLayout({
      tree: {
        direction: 'column',
        firstPercent: 70,
        first: 'terminal',
        second: { direction: 'row', firstPercent: 50, first: 'card', second: 'notes' },
      },
      maximized: null,
    });
    renderPanes();
    const outer = screen.getByRole('separator', {
      name: 'Resize Terminal against Plan, Notes and Files',
    });
    expect(outer.getAttribute('aria-orientation')).toBe('horizontal');
    expect(outer.getAttribute('aria-valuenow')).toBe('70');
    expect(regionOf(terminalPane())).toEqual({
      left: '0%',
      top: '0%',
      width: '100%',
      height: '70%',
    });
  });

  it('shows the default layout for a layout stored by the two-pane board', () => {
    localStorage.setItem(
      'tracker.paneLayout',
      JSON.stringify({ direction: 'column', first: 'terminal', firstPercent: 70, maximized: null }),
    );
    renderPanes();
    expect(mainSplitter().getAttribute('aria-valuenow')).toBe('40');
    expect(regionOf(notesPane())).toMatchObject({ top: '70%' });
  });

  it('resizes with a separator and resets its default share on double click', () => {
    renderPanes();
    fireEvent.keyDown(cardNotesSplitter(), { key: 'ArrowUp' });
    expect(storedLayout()).toMatchObject({ tree: { first: { firstPercent: 65 } } });
    expect(regionOf(notesPane())).toMatchObject({ top: '65%', height: '35%' });
    fireEvent.keyDown(mainSplitter(), { key: 'End' });
    expect(storedLayout()).toMatchObject({ tree: { firstPercent: 80 } });
    fireEvent.doubleClick(mainSplitter());
    fireEvent.doubleClick(cardNotesSplitter());
    expect(storedLayout()).toEqual(defaultPaneLayout);
  });

  it('writes the pane split once a drag ends, not while it moves', () => {
    renderPanes();
    const container = mainSplitter().parentElement;
    if (container === null) throw new Error('no pane container');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
    fireEvent.pointerDown(mainSplitter(), { button: 0, pointerId: 1, clientX: 400, clientY: 10 });
    fireEvent.pointerMove(mainSplitter(), { pointerId: 1, clientX: 500, clientY: 10 });
    expect(mainSplitter().getAttribute('aria-valuenow')).toBe('50');
    expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
    fireEvent.pointerUp(mainSplitter(), { pointerId: 1, clientX: 600, clientY: 10 });
    expect(storedLayout()).toMatchObject({ tree: { firstPercent: 60 } });
  });

  it('measures a nested separator against the region it divides', () => {
    renderPanes();
    const container = mainSplitter().parentElement;
    if (container === null) throw new Error('no pane container');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
    const splitter = cardNotesSplitter();
    fireEvent.pointerDown(splitter, { button: 0, pointerId: 1, clientX: 100, clientY: 420 });
    fireEvent.pointerUp(splitter, { pointerId: 1, clientX: 100, clientY: 300 });
    expect(storedLayout()).toMatchObject({ tree: { first: { firstPercent: 50 } } });
  });

  it('takes up a stored layout after a splitter drag was cancelled', () => {
    renderPanes();
    const container = mainSplitter().parentElement;
    if (container === null) throw new Error('no pane container');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
    fireEvent.pointerDown(mainSplitter(), { button: 0, pointerId: 1, clientX: 400, clientY: 10 });
    fireEvent.pointerMove(mainSplitter(), { pointerId: 1, clientX: 500, clientY: 10 });
    fireEvent.pointerCancel(mainSplitter(), { pointerId: 1 });
    act(() => {
      paneLayoutSetting.write(resizedLayout(defaultPaneLayout, [], 30));
    });
    expect(mainSplitter().getAttribute('aria-valuenow')).toBe('30');
  });

  describe('on a narrow screen', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('stacks the panes in a column without changing the stored layout', () => {
      emulateScreenWidth(800);
      renderPanes();
      expect(mainSplitter().getAttribute('aria-orientation')).toBe('horizontal');
      expect(regionOf(terminalPane())).toMatchObject({ top: '40%', width: '100%' });
      expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
    });

    it('offers no pane menu and no dragging by the title bar', () => {
      emulateScreenWidth(800);
      renderPanes();
      expect(within(planPane()).queryByRole('button', { name: 'Plan pane menu' })).toBeNull();
      startDrag(terminalPane(), { clientX: 200, clientY: 20 });
      expect(planPane().querySelector('[data-drop-side]')).toBeNull();
    });

    it('resizes and maximizes the stacked panes without writing the stored layout', async () => {
      emulateScreenWidth(800);
      renderPanes();
      fireEvent.keyDown(mainSplitter(), { key: 'ArrowDown' });
      expect(mainSplitter().getAttribute('aria-valuenow')).toBe('45');
      await userEvent.click(within(planPane()).getByRole('button', { name: 'Maximize Plan pane' }));
      expect(screen.queryByRole('region', { name: 'Terminal pane' })).toBeNull();
      expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
    });

    it('returns to the stored layout when the window widens', () => {
      emulateScreenWidth(800);
      renderPanes();
      fireEvent.keyDown(mainSplitter(), { key: 'ArrowDown' });
      act(() => {
        emulateScreenWidth(1200);
      });
      expect(mainSplitter().getAttribute('aria-orientation')).toBe('vertical');
      expect(mainSplitter().getAttribute('aria-valuenow')).toBe('40');
    });
  });

  describe('on a phone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const paneSwitch = (name: string) =>
      within(screen.getByRole('group', { name: 'Shown pane' })).getByRole('button', { name });

    it('shows the plan pane alone at first, with a Plan, Notes, Files and Terminal switch', () => {
      emulateScreenWidth(390);
      renderPanes();
      expect(paneSwitch('Plan').getAttribute('aria-pressed')).toBe('true');
      expect(paneSwitch('Notes').getAttribute('aria-pressed')).toBe('false');
      expect(paneSwitch('Files').getAttribute('aria-pressed')).toBe('false');
      expect(paneSwitch('Terminal').getAttribute('aria-pressed')).toBe('false');
      expect(planPane().hidden).toBe(false);
      expect(screen.queryByRole('region', { name: 'Terminal pane' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Notes pane' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Files pane' })).toBeNull();
      expect(terminalShown()).toBe('false');
      expect(screen.queryByRole('separator')).toBeNull();
    });

    it('switches to the notes alone and to the terminal without writing the stored layout', async () => {
      emulateScreenWidth(390);
      renderPanes();
      await userEvent.click(paneSwitch('Notes'));
      expect(screen.getByRole('region', { name: 'Notes pane' })).toBeDefined();
      expect(screen.queryByRole('region', { name: 'Plan pane' })).toBeNull();
      expect(terminalShown()).toBe('false');
      await userEvent.click(paneSwitch('Terminal'));
      expect(terminalShown()).toBe('true');
      expect(screen.queryByRole('region', { name: 'Notes pane' })).toBeNull();
      expect(localStorage.getItem('tracker.paneLayout')).toBeNull();
    });

    it('switches panes with icon buttons named by their title, as the activity bar does', () => {
      emulateScreenWidth(390);
      renderPanes();
      for (const name of ['Plan', 'Notes', 'Terminal']) {
        const button = paneSwitch(name);
        expect(button.getAttribute('title')).toBe(name);
        expect(button.textContent).toBe('');
        expect(button.querySelector('svg.activity-icon')).not.toBeNull();
      }
    });

    it('draws the Terminal pane icon differently from the Sessions view icon on the same screen', () => {
      emulateScreenWidth(390);
      renderPanes();
      render(<ActivityBar view="sessions" waitingCount={0} onSelect={() => undefined} />);
      const sessionsIcon = screen
        .getByRole('button', { name: 'Sessions' })
        .querySelector('svg')?.innerHTML;
      const terminalIcon = paneSwitch('Terminal').querySelector('svg')?.innerHTML;
      expect(terminalIcon).toBeDefined();
      expect(terminalIcon).not.toBe(sessionsIcon);
    });

    it('offers no maximize and no pane menu, since one pane always fills the screen', () => {
      emulateScreenWidth(390);
      renderPanes();
      expect(within(planPane()).queryByRole('button', { name: 'Maximize Plan pane' })).toBeNull();
      expect(within(planPane()).queryByRole('button', { name: 'Plan pane menu' })).toBeNull();
    });

    it('shows the pane last chosen for this card first', () => {
      phonePanesSetting.write(withPhonePane(withPhonePane([], 7, 'notes'), 8, 'card'));
      emulateScreenWidth(390);
      renderPanes();
      expect(paneSwitch('Notes').getAttribute('aria-pressed')).toBe('true');
    });

    it('remembers the chosen pane for this card only', async () => {
      phonePanesSetting.write(withPhonePane([], 8, 'card'));
      emulateScreenWidth(390);
      renderPanes();
      await userEvent.click(paneSwitch('Terminal'));
      expect(phonePaneOf(phonePanesSetting.read(), 7)).toBe('terminal');
      expect(phonePaneOf(phonePanesSetting.read(), 8)).toBe('card');
    });

    it('keeps a single line above the panes, with no second row', () => {
      emulateScreenWidth(390);
      renderPanes();
      expect(document.querySelector('.pane-details-row')).toBeNull();
      const panes = document.querySelector('.card-panes');
      const siblings = [...(panes?.parentElement?.children ?? [])];
      const above = siblings.slice(0, panes === null ? 0 : siblings.indexOf(panes));
      expect(above.map((element) => element.className)).toEqual(['pane-chooser-row']);
    });

    it('puts the plan heading and the plan tools in the title bar of the Plan pane', () => {
      emulateScreenWidth(390);
      renderPanes();
      const bar = titleBarOf(planPane());
      expect(within(bar).getByText('card details')).toBeDefined();
      expect(within(bar).getByRole('button', { name: 'Plan tool' })).toBeDefined();
      expect(within(bar).queryByText('Plan')).toBeNull();
    });

    it('gives the Notes pane no title bar', async () => {
      emulateScreenWidth(390);
      renderPanes();
      await userEvent.click(paneSwitch('Notes'));
      expect(notesPane().querySelector('.pane-title-bar')).toBeNull();
    });

    it('gives the Terminal pane no title bar', async () => {
      emulateScreenWidth(390);
      renderPanes();
      await userEvent.click(paneSwitch('Terminal'));
      expect(terminalPane().querySelector('.pane-title-bar')).toBeNull();
    });

    it('puts the heading before the pane icons on their line', () => {
      emulateScreenWidth(390);
      renderPanes();
      const row = document.querySelector<HTMLElement>('.pane-chooser-row');
      expect(row?.firstElementChild?.textContent).toBe('card heading');
      expect(row?.lastElementChild).toBe(screen.getByRole('group', { name: 'Shown pane' }));
    });

    it('shows neither the phone heading nor the details on a wide screen', () => {
      renderPanes();
      expect(screen.queryByText('card heading')).toBeNull();
      expect(screen.queryByText('card details')).toBeNull();
    });

    it('brings the split back when the screen widens', () => {
      emulateScreenWidth(390);
      renderPanes();
      act(() => {
        emulateScreenWidth(1200);
      });
      expect(screen.queryByRole('group', { name: 'Shown pane' })).toBeNull();
      expect(mainSplitter().getAttribute('aria-orientation')).toBe('vertical');
    });
  });

  it('puts the plan tools in the Plan title bar right after the title, before the pane buttons', () => {
    renderPanes();
    const bar = titleBarOf(planPane());
    const title = within(bar).getByText('Plan');
    const tool = within(bar).getByRole('button', { name: 'Plan tool' });
    expect(title.closest('.pane-title-group')?.contains(tool)).toBe(true);
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Plan tool', 'Plan pane menu', 'Maximize Plan pane']);
    expect(within(titleBarOf(notesPane())).queryByRole('button', { name: 'Plan tool' })).toBeNull();
  });

  it('takes up a layout reset written elsewhere without a reload', async () => {
    renderPanes();
    await userEvent.click(
      within(terminalPane()).getByRole('button', { name: 'Terminal pane menu' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Top' }));
    expect(regionOf(terminalPane())).toMatchObject({ top: '0%', height: '50%' });
    act(() => {
      paneLayoutSetting.write(defaultPaneLayout);
    });
    expect(mainSplitter().getAttribute('aria-orientation')).toBe('vertical');
    expect(regionOf(terminalPane())).toMatchObject({ left: '40%', height: '100%' });
  });
});
