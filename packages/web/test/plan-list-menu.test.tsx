import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PlanItem, PlanList } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { PlanListMenu } from '../src/components/PlanListMenu.tsx';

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

function renderMenu(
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
  render(
    <>
      <PlanListMenu lists={lists} items={items} shownListId={shownListId} {...handlers} />
      <p>Outside</p>
    </>,
  );
  return handlers;
}

const menuButton = () => screen.getByRole('button', { name: /^Plan list: / });
const openMenu = async () => {
  await userEvent.click(menuButton());
  return screen.getByRole('menu', { name: 'Plan lists' });
};
const action = (menu: HTMLElement, name: string) => within(menu).getByRole('menuitem', { name });

describe('PlanListMenu', () => {
  it('shows the name of the shown list on a closed menu button', () => {
    renderMenu([main, bugs, ideas], 2);
    const button = menuButton();
    expect(button.getAttribute('aria-label')).toBe('Plan list: Bugs');
    expect(button.textContent).toBe('Bugs');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('lists every list in order, checks the shown one and marks the working one', async () => {
    renderMenu([main, bugs, ideas], 2);
    const menu = await openMenu();
    const choices = within(menu).getAllByRole('menuitemradio');
    expect(choices.map((each) => each.getAttribute('aria-label'))).toEqual([
      'Main, working list',
      'Bugs',
      'Ideas',
    ]);
    expect(choices.map((each) => each.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(choices[0]?.querySelector('.plan-list-working')).not.toBeNull();
    expect(choices[0]?.textContent).toContain('Working list');
    expect(choices[1]?.textContent).not.toContain('Working list');
    expect(within(menu).getByRole('separator')).toBeDefined();
  });

  it('shows the list chosen in the menu and closes it with the focus on its button', async () => {
    const { onShow } = renderMenu();
    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: 'Ideas' }));
    expect(onShow).toHaveBeenCalledWith(3);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it('adds a list by name from New list and cancels with Escape', async () => {
    const { onAdd } = renderMenu();
    await userEvent.click(action(await openMenu(), 'New list…'));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), ' Later {Enter}');
    expect(onAdd).toHaveBeenCalledWith('Later');
    expect(document.activeElement).toBe(menuButton());
    await userEvent.click(action(await openMenu(), 'New list…'));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), 'Nope{Escape}');
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox', { name: 'New list name' })).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it('keeps the button of a single list, quieter, so New list stays one click away', async () => {
    const { onAdd } = renderMenu([main], 1, []);
    expect(menuButton().getAttribute('aria-label')).toBe('Plan list: Main');
    expect(menuButton().dataset['single']).toBe('true');
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Delete list…' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Make working list' })).toBeNull();
    await userEvent.click(action(menu, 'New list…'));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), 'Bugs{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Bugs');
  });

  it('makes the shown list the working one', async () => {
    const { onMakeWorking } = renderMenu([main, bugs, ideas], 2);
    await userEvent.click(action(await openMenu(), 'Make working list'));
    expect(onMakeWorking).toHaveBeenCalledWith(2);
  });

  it('offers no Make working list for the working list and no moves past either end', async () => {
    renderMenu([main, bugs], 1, []);
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Make working list' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Move up' })).toBeNull();
    expect(action(menu, 'Move down')).toBeDefined();
  });

  it('moves the shown list up or down', async () => {
    const { onMove } = renderMenu([main, bugs, ideas], 2);
    await userEvent.click(action(await openMenu(), 'Move up'));
    expect(onMove).toHaveBeenLastCalledWith(2, 1);
    await userEvent.click(action(await openMenu(), 'Move down'));
    expect(onMove).toHaveBeenLastCalledWith(2, 3);
  });

  it('renames the shown list in place', async () => {
    const { onRename } = renderMenu([main, bugs], 1);
    await userEvent.click(action(await openMenu(), 'Rename…'));
    const field = screen.getByRole('textbox', { name: 'Name of list Main' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Work{Enter}');
    expect(onRename).toHaveBeenCalledWith(1, 'Work');
    expect(document.activeElement).toBe(menuButton());
  });

  it('deletes an empty list at once', async () => {
    const { onDelete } = renderMenu([main, bugs, ideas], 3);
    await userEvent.click(action(await openMenu(), 'Delete list…'));
    expect(onDelete).toHaveBeenCalledWith(3, false);
  });

  it('asks before deleting a list together with its steps', async () => {
    const { onDelete } = renderMenu([main, bugs, ideas], 2);
    await userEvent.click(action(await openMenu(), 'Delete list…'));
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog', { name: 'Delete Bugs and its 2 steps?' });
    expect(confirm.textContent).toContain('The 2 steps are deleted for good.');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(menuButton());
    await userEvent.click(action(await openMenu(), 'Delete list…'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete list and steps' }));
    expect(onDelete).toHaveBeenCalledWith(2, true);
  });

  it('opens from the keyboard on Enter, Space or ArrowDown with the focus on the shown list', async () => {
    renderMenu([main, bugs, ideas], 2);
    for (const key of ['{Enter}', ' ', '{ArrowDown}']) {
      menuButton().focus();
      await userEvent.keyboard(key);
      const menu = screen.getByRole('menu', { name: 'Plan lists' });
      expect(document.activeElement).toBe(
        within(menu).getByRole('menuitemradio', { name: 'Bugs' }),
      );
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(menuButton());
    }
  });

  it('moves through the menu with the arrows and picks a list with Enter', async () => {
    const { onShow } = renderMenu([main, bugs, ideas], 1);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Ideas');
    await userEvent.keyboard('{ArrowUp}');
    await userEvent.keyboard('{Enter}');
    expect(onShow).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it('closes when pressed outside', async () => {
    renderMenu();
    await openMenu();
    fireEvent.pointerDown(screen.getByText('Outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
