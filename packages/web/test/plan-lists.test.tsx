import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PlanItem, PlanList } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { PlanLists } from '../src/components/PlanLists.tsx';

function list(id: number, name: string, position: number, working = false): PlanList {
  return { id, cardId: 1, name, position, working };
}

function step(id: number, listId: number): PlanItem {
  return {
    id,
    cardId: 1,
    listId,
    position: 1,
    text: `Step ${String(id)}`,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  };
}

const main = list(1, 'Main', 1, true);
const bugs = list(2, 'Bugs', 2);
const ideas = list(3, 'Ideas', 3);

function renderLists(
  lists: readonly PlanList[] = [main, bugs, ideas],
  shownListId = 1,
  items: readonly PlanItem[] = [step(10, 1), step(20, 2), step(21, 2)],
) {
  const handlers = {
    onShow: vi.fn(),
    onAdd: vi.fn(() => Promise.resolve()),
    onRename: vi.fn(),
    onMakeWorking: vi.fn(),
    onMove: vi.fn(),
    onDelete: vi.fn(),
  };
  render(<PlanLists lists={lists} items={items} shownListId={shownListId} {...handlers} />);
  return handlers;
}

const tab = (name: RegExp | string) => screen.getByRole('tab', { name });
const openMenu = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'List actions' }));
  return screen.getByRole('menu', { name: 'List actions' });
};

describe('PlanLists', () => {
  it('shows each list as a tab in order, marks the working one and selects the shown one', () => {
    renderLists([main, bugs, ideas], 2);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((each) => each.textContent)).toEqual(['Main', 'Bugs', 'Ideas']);
    expect(tab('Main, working list').querySelector('.plan-list-working')).not.toBeNull();
    expect(tab('Bugs').getAttribute('aria-selected')).toBe('true');
    expect(tab('Main, working list').getAttribute('aria-selected')).toBe('false');
  });

  it('shows another list when its tab is chosen', async () => {
    const { onShow } = renderLists();
    await userEvent.click(tab('Ideas'));
    expect(onShow).toHaveBeenCalledWith(3);
  });

  it('adds a list by name from the plus button and cancels with Escape', async () => {
    const { onAdd } = renderLists();
    await userEvent.click(screen.getByRole('button', { name: 'New list' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), ' Later {Enter}');
    expect(onAdd).toHaveBeenCalledWith('Later');
    await userEvent.click(screen.getByRole('button', { name: 'New list' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), 'Nope{Escape}');
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox', { name: 'New list name' })).toBeNull();
  });

  it('makes the shown list the working one from its menu', async () => {
    const { onMakeWorking } = renderLists([main, bugs, ideas], 2);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Make working' }));
    expect(onMakeWorking).toHaveBeenCalledWith(2);
  });

  it('shows a single list as no tabs and no menu, only the New list button', async () => {
    const { onAdd } = renderLists([main], 1, []);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('button', { name: 'List actions' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'New list' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), 'Bugs{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Bugs');
  });

  it('offers no Make working for the working list and no moves past either end', async () => {
    renderLists([main, bugs], 1, []);
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Make working' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Move left' })).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Move right' })).toBeDefined();
  });

  it('fades the edge of the tab row that has more tabs scrolled out of sight', () => {
    renderLists();
    const tabs = screen.getByRole('tablist');
    const lists = tabs.parentElement;
    Object.defineProperty(tabs, 'scrollWidth', { configurable: true, value: 500 });
    Object.defineProperty(tabs, 'clientWidth', { configurable: true, value: 200 });
    tabs.scrollLeft = 0;
    fireEvent.scroll(tabs);
    expect(lists?.dataset['overflow']).toBe('after');
    tabs.scrollLeft = 150;
    fireEvent.scroll(tabs);
    expect(lists?.dataset['overflow']).toBe('both');
    tabs.scrollLeft = 300;
    fireEvent.scroll(tabs);
    expect(lists?.dataset['overflow']).toBe('before');
    Object.defineProperty(tabs, 'scrollWidth', { configurable: true, value: 200 });
    tabs.scrollLeft = 0;
    fireEvent.scroll(tabs);
    expect(lists?.dataset['overflow']).toBeUndefined();
  });

  it('moves the shown list left or right', async () => {
    const { onMove } = renderLists([main, bugs, ideas], 2);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Move left' }));
    expect(onMove).toHaveBeenLastCalledWith(2, 1);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Move right' }));
    expect(onMove).toHaveBeenLastCalledWith(2, 3);
  });

  it('renames the shown list in place', async () => {
    const { onRename } = renderLists([main, bugs], 1);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Rename' }));
    const field = screen.getByRole('textbox', { name: 'Name of list Main' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Work{Enter}');
    expect(onRename).toHaveBeenCalledWith(1, 'Work');
  });

  it('deletes an empty list at once', async () => {
    const { onDelete } = renderLists([main, bugs, ideas], 3);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Delete list' }));
    expect(onDelete).toHaveBeenCalledWith(3, false);
  });

  it('asks before deleting a list together with its steps', async () => {
    const { onDelete } = renderLists([main, bugs, ideas], 2);
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Delete list' }));
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog', { name: 'Delete Bugs and its 2 steps?' });
    expect(confirm.textContent).toContain('The 2 steps are deleted for good.');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Delete list' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete list and steps' }));
    expect(onDelete).toHaveBeenCalledWith(2, true);
  });

  it('opens the menu of a list on a right click of its tab', () => {
    const { onShow } = renderLists([main, bugs, ideas], 1);
    fireEvent.contextMenu(tab('Ideas'));
    expect(onShow).toHaveBeenCalledWith(3);
    expect(screen.getByRole('menu', { name: 'List actions' })).toBeDefined();
  });

  it('closes the menu with Escape and gives the focus back to its button', async () => {
    renderLists();
    await openMenu();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'List actions' }));
  });
});
