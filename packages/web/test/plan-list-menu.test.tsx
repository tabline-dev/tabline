import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    doneUnseen: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  };
}

const stylesheet = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

function ruleOf(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(stylesheet)?.[1] ?? '';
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
      'All lists',
      'Main, working list',
      'Bugs',
      'Ideas',
    ]);
    expect(choices.map((each) => each.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
      'false',
    ]);
    expect(choices[1]?.querySelector('.plan-list-working')).not.toBeNull();
    expect(choices[1]?.textContent).toContain('Working list');
    expect(choices[2]?.textContent).not.toContain('Working list');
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
    await userEvent.click(action(await openMenu(), 'New list'));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), ' Later {Enter}');
    expect(onAdd).toHaveBeenCalledWith('Later');
    expect(document.activeElement).toBe(menuButton());
    await userEvent.click(action(await openMenu(), 'New list'));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), 'Nope{Escape}');
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('textbox', { name: 'New list name' })).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it('draws New list as the tab of the session picker New session button, above the lists', async () => {
    renderMenu();
    const menu = await openMenu();
    const newList = action(menu, 'New list');
    expect(newList.classList.contains('picker-new-session')).toBe(true);
    expect(newList.querySelector('svg')).not.toBeNull();
    expect(
      newList.compareDocumentPosition(within(menu).getAllByRole('menuitemradio')[0] as Node),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('keeps the button of a single list, quieter, so New list stays one click away', async () => {
    const { onAdd } = renderMenu([main], 1, []);
    expect(menuButton().getAttribute('aria-label')).toBe('Plan list: Main');
    expect(menuButton().dataset['single']).toBe('true');
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Delete list Main' })).toBeNull();
    expect(action(menu, 'Rename list Main')).toBeDefined();
    await userEvent.click(action(menu, 'New list'));
    await userEvent.type(screen.getByRole('textbox', { name: 'New list name' }), 'Bugs{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Bugs');
  });

  it('gives every list its own rename and delete buttons and offers no moves', async () => {
    renderMenu();
    const menu = await openMenu();
    for (const name of ['Main', 'Bugs', 'Ideas']) {
      const row = action(menu, `Rename list ${name}`).closest('.plan-list-row');
      expect(row?.getAttribute('aria-label')).toBe(name);
      expect(
        within(row as HTMLElement).getByRole('menuitem', { name: `Delete list ${name}` }),
      ).toBeDefined();
      expect(
        within(row as HTMLElement)
          .getByRole('menuitem', { name: `Rename list ${name}` })
          .querySelector('svg'),
      ).not.toBeNull();
    }
    expect(within(menu).queryByRole('menuitem', { name: /^Move/ })).toBeNull();
  });

  it('makes a list the working one from its row, and offers it on no working list', async () => {
    const { onMakeWorking } = renderMenu([main, bugs, ideas], 1);
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Make Main the working list' })).toBeNull();
    await userEvent.click(action(menu, 'Make Bugs the working list'));
    expect(onMakeWorking).toHaveBeenCalledWith(2);
  });

  it('renames a list in its row and keeps the menu open on that row', async () => {
    const { onRename, onShow } = renderMenu([main, bugs], 1);
    await userEvent.click(action(await openMenu(), 'Rename list Bugs'));
    const field = screen.getByRole('textbox', { name: 'Name of list Bugs' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Crashes{Enter}');
    expect(onRename).toHaveBeenCalledWith(2, 'Crashes');
    expect(onShow).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Bugs' }));
  });

  it('cancels a rename with Escape and leaves the menu open', async () => {
    const { onRename } = renderMenu([main, bugs], 1);
    await userEvent.click(action(await openMenu(), 'Rename list Main'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name of list Main' }), 'X{Escape}');
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Plan lists' })).toBeDefined();
    expect(document.activeElement).toBe(
      screen.getByRole('menuitemradio', { name: 'Main, working list' }),
    );
  });

  it('asks before deleting even an empty list', async () => {
    const { onDelete } = renderMenu([main, bugs, ideas], 1);
    await userEvent.click(action(await openMenu(), 'Delete list Ideas'));
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog', { name: 'Delete Ideas?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete list' }));
    expect(onDelete).toHaveBeenCalledWith(3, false);
  });

  it('asks before deleting a list together with its steps', async () => {
    const { onDelete } = renderMenu([main, bugs, ideas], 1);
    await userEvent.click(action(await openMenu(), 'Delete list Bugs'));
    expect(onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog', { name: 'Delete Bugs and its 2 steps?' });
    expect(confirm.textContent).toContain('The 2 steps are deleted for good.');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(menuButton());
    await userEvent.click(action(await openMenu(), 'Delete list Bugs'));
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

  it('reaches the buttons of a row with ArrowRight or Tab and comes back with ArrowLeft', async () => {
    renderMenu([main, bugs, ideas], 2);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Make Bugs the working list');
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rename list Bugs');
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Delete list Bugs');
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Bugs');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Ideas');
  });

  it('renames the focused list with F2 and deletes it with Delete', async () => {
    const { onRename } = renderMenu([main, bugs, ideas], 2);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}{F2}');
    await userEvent.keyboard('{Control>}a{/Control}Crashes{Enter}');
    expect(onRename).toHaveBeenCalledWith(2, 'Crashes');
    await userEvent.keyboard('{ArrowDown}{Delete}');
    expect(screen.getByRole('alertdialog', { name: 'Delete Ideas?' })).toBeDefined();
  });

  it('cycles the delete confirmation between Cancel and Delete list with Tab and deletes with Enter', async () => {
    const { onDelete } = renderMenu([main, bugs, ideas], 1);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Delete}');
    const confirm = screen.getByRole('alertdialog', { name: 'Delete Ideas?' });
    expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(
      within(confirm).getByRole('button', { name: 'Delete list' }),
    );
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(
      within(confirm).getByRole('button', { name: 'Delete list' }),
    );
    await userEvent.keyboard('{Enter}');
    expect(onDelete).toHaveBeenCalledWith(3, false);
  });

  it('returns from the delete confirmation to the menu with Escape', async () => {
    const { onDelete } = renderMenu([main, bugs, ideas], 1);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Delete}{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Bugs');
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('stays closed when a rename field loses focus to a press outside the menu', async () => {
    renderMenu([main, bugs, ideas], 2);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}{F2}');
    const field = screen.getByRole('textbox', { name: 'Name of list Bugs' });
    act(() => {
      fireEvent.pointerDown(screen.getByText('Outside'));
      fireEvent.blur(field);
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('offers no Delete key on the only list', async () => {
    renderMenu([main], 1, []);
    menuButton().focus();
    await userEvent.keyboard('{ArrowDown}{Delete}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('moves the open menu left so it stays inside a narrow window', async () => {
    vi.stubGlobal('innerWidth', 390);
    const measure = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'menu'
          ? DOMRect.fromRect({ x: 180, y: 100, width: 320, height: 200 })
          : DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 });
      });
    renderMenu();
    const menu = await openMenu();
    expect(menu.style.left).toBe('-118px');
    measure.mockRestore();
    vi.unstubAllGlobals();
  });

  it('closes when pressed outside', async () => {
    renderMenu();
    await openMenu();
    fireEvent.pointerDown(screen.getByText('Outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('offers All lists only when there are several', async () => {
    const { onShow } = renderMenu([main, bugs], 1);
    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: 'All lists' }));
    expect(onShow).toHaveBeenCalledWith('all');
    cleanup();
    renderMenu([main], 1);
    const single = await openMenu();
    expect(within(single).queryByRole('menuitemradio', { name: 'All lists' })).toBeNull();
  });

  it('marks the row of the shown list as current, icons included', async () => {
    renderMenu([main, bugs, ideas], 2);
    const menu = await openMenu();
    const rows = [...menu.querySelectorAll<HTMLElement>('.plan-list-row')];
    expect(rows.map((row) => row.dataset['current'])).toEqual(['false', 'false', 'true', 'false']);
    const current = rows[2];
    expect(current?.querySelector('[aria-checked="true"]')).not.toBeNull();
    expect(current?.querySelector('.plan-list-row-actions')).not.toBeNull();
  });

  it('draws the current, hovered and focused highlight as one box on the whole row', () => {
    const highlight = ruleOf(
      '.plan-list-row[data-current="true"],\n.plan-list-row:hover,\n.plan-list-row:focus-within',
    );
    expect(highlight).toMatch(/background:\s*var\(--row-active\)/);
    expect(ruleOf('.plan-list-row')).toMatch(/border-radius:\s*4px/);
    expect(ruleOf('.plan-list-row:has(:focus-visible)')).toMatch(
      /outline:\s*1px solid var\(--accent\)/,
    );
    const inner = ruleOf(
      '.pane-menu-popup .plan-list-row [role^="menuitem"]:hover,\n.pane-menu-popup .plan-list-row [role^="menuitem"]:focus',
    );
    expect(inner).toMatch(/background:\s*none/);
    expect(inner).toMatch(/outline:\s*none/);
  });
});
