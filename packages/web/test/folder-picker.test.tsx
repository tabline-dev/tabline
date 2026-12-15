import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FolderListing } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emulateScreenWidth } from './screen-width.ts';

const client = vi.hoisted(() => ({
  listFolders: vi.fn(),
  listRecentFolders: vi.fn(),
  checkSpaceFolder: vi.fn(),
  createSpace: vi.fn(),
  createFolder: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { SpaceForm } = await import('../src/components/SpaceForm.tsx');

const userHome = '/home/me';

function listingOf(path: string, names: readonly string[], truncated = false): FolderListing {
  const parent = path === '/' ? null : path.slice(0, path.lastIndexOf('/')) || '/';
  return {
    path,
    parent,
    truncated,
    folders: names.map((name) => ({
      name,
      path: path === '/' ? `/${name}` : `${path}/${name}`,
      hidden: name.startsWith('.'),
    })),
  };
}

const disk = new Map<string, FolderListing>([
  ['/', listingOf('/', ['home', 'srv'])],
  ['/home', listingOf('/home', ['me'])],
  [userHome, listingOf(userHome, ['.config', 'code', 'Documents'])],
  [`${userHome}/code`, listingOf(`${userHome}/code`, ['tracker', 'notes'])],
  [`${userHome}/code/tracker`, listingOf(`${userHome}/code/tracker`, [])],
]);

function expanded(path: string): string {
  if (path === '~') return userHome;
  if (path.startsWith('~/')) return `${userHome}/${path.slice(2)}`;
  return path;
}

const dialog = () => screen.getByRole('dialog', { name: 'Choose a folder' });
const option = (name: string) => within(dialog()).getByRole('treeitem', { name });
const pathField = () =>
  within(dialog()).getByRole<HTMLInputElement>('combobox', { name: 'Folder path' });
const form = () => screen.getByRole('form', { name: 'New space' });

function renderForm() {
  const onCancel = vi.fn();
  const onCreated = vi.fn();
  render(<SpaceForm className="settings-space-form" onCreated={onCreated} onCancel={onCancel} />);
  return { onCancel, onCreated };
}

async function openFolderRow(position: number) {
  await userEvent.click(
    within(form()).getByRole('button', { name: new RegExp(`^Folder ${String(position)}:`) }),
  );
  await within(dialog()).findAllByRole('treeitem');
}

async function waitForListingOf(path: string) {
  await waitFor(() => {
    expect(pathField().value).toBe(path);
  });
}

describe('the folder picker of a space folder row', () => {
  beforeEach(() => {
    client.listFolders.mockReset();
    client.listFolders.mockImplementation((path: string, includeHidden: boolean) => {
      const listing = disk.get(expanded(path));
      if (listing === undefined) return Promise.resolve(null);
      return Promise.resolve({
        ...listing,
        folders: listing.folders.filter((entry) => includeHidden || !entry.hidden),
      });
    });
    client.listRecentFolders.mockReset();
    client.listRecentFolders.mockResolvedValue([]);
    client.checkSpaceFolder.mockReset();
    client.checkSpaceFolder.mockImplementation((path: string) =>
      Promise.resolve({ path, exists: !path.includes('fresh') }),
    );
    client.createSpace.mockReset();
    client.createSpace.mockResolvedValue({ id: 1, name: 'Work', folders: [], createdAt: '' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows an empty row as a button that asks to choose a folder', () => {
    renderForm();
    const row = within(form()).getByRole('button', { name: /^Folder 1:/ });
    expect(row.textContent).toBe('Choose a folder…');
    expect(within(form()).queryByRole('textbox', { name: 'Folder 1' })).toBeNull();
  });

  it('opens in the home folder and lists its sub-folders without hidden ones', async () => {
    renderForm();
    await openFolderRow(1);
    expect(client.listFolders).toHaveBeenCalledWith('~', false);
    await waitForListingOf(userHome);
    const folders = within(dialog()).getByRole('group', { name: 'Folders' });
    expect(
      within(folders)
        .getAllByRole('treeitem')
        .map((row) => row.textContent),
    ).toEqual([userHome, 'code', 'Documents']);
  });

  it('shows hidden folders once Show hidden is on', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.click(within(dialog()).getByRole('checkbox', { name: 'Show hidden' }));
    expect(await within(dialog()).findByRole('treeitem', { name: '.config' })).toBeDefined();
    expect(client.listFolders).toHaveBeenLastCalledWith(userHome, true);
  });

  it('does not submit the surrounding form when Enter is pressed on Show hidden', async () => {
    const onSubmit = vi.fn();
    renderForm();
    form().addEventListener('submit', onSubmit);
    await userEvent.type(within(form()).getByRole('textbox', { name: 'Name' }), 'Work');
    await openFolderRow(1);
    await waitForListingOf(userHome);
    within(dialog()).getByRole('checkbox', { name: 'Show hidden' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(client.createSpace).not.toHaveBeenCalled();
  });

  it('opens a folder on click and walks back through the breadcrumb', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    const crumbs = within(dialog()).getByRole('navigation', { name: 'Path' });
    expect(
      within(crumbs)
        .getAllByRole('button')
        .map((crumb) => crumb.textContent),
    ).toEqual(['/', 'home', 'me', 'code']);
    await userEvent.click(within(crumbs).getByRole('button', { name: 'home' }));
    await waitForListingOf('/home');
    expect(option('me')).toBeDefined();
  });

  it('puts the chosen folder into the row and creates the space with it', async () => {
    const { onCreated } = renderForm();
    await userEvent.type(within(form()).getByRole('textbox', { name: 'Name' }), 'Work');
    await openFolderRow(1);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Choose this folder' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe(
      `${userHome}/code`,
    );
    await userEvent.click(within(form()).getByRole('button', { name: 'Create space' }));
    expect(client.createSpace).toHaveBeenCalledWith('Work', [`${userHome}/code`]);
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it('lists at most 8 recent session folders first, leaving out those already in the space', async () => {
    const recent = [
      `${userHome}/code`,
      ...Array.from({ length: 10 }, (_, index) => `/srv/app-${String(index)}`),
    ];
    client.listRecentFolders.mockResolvedValue(recent);
    renderForm();
    await openFolderRow(1);
    await userEvent.click(option(`${userHome}/code`));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(form()).getByRole('button', { name: 'Add another folder' }));
    await openFolderRow(2);
    const recentGroup = within(dialog()).getByRole('group', { name: 'Recent folders' });
    expect(
      within(recentGroup)
        .getAllByRole('treeitem')
        .map((row) => row.textContent),
    ).toEqual(recent.slice(1, 9));
    await userEvent.click(option('/srv/app-3'));
    expect(within(form()).getByRole('button', { name: /^Folder 2:/ }).textContent).toBe(
      '/srv/app-3',
    );
  });

  it('moves through the tree with the arrow keys from the chosen folder, opening one with Enter', async () => {
    client.listRecentFolders.mockResolvedValue(['/srv']);
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    expect(document.activeElement).toBe(pathField());
    const activeRow = () =>
      document.getElementById(pathField().getAttribute('aria-activedescendant') ?? '');
    expect(activeRow()).toBeNull();
    await userEvent.keyboard('{ArrowDown}');
    expect(activeRow()).toBe(option('code'));
    await userEvent.keyboard('{Enter}');
    await waitForListingOf(`${userHome}/code`);
    expect(option('tracker').getAttribute('aria-level')).toBe('3');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe('/srv');
  });

  it('shows a folder outside the home folder under the top folder, with its siblings', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '/home{Enter}');
    await waitForListingOf('/home');
    expect(
      within(dialog())
        .getAllByRole('treeitem')
        .map((row) => [row.textContent, row.getAttribute('aria-level')]),
    ).toEqual([
      ['/', '1'],
      ['home', '2'],
      ['me', '3'],
      ['srv', '2'],
    ]);
  });

  it('keeps sibling folders in view when one is opened, and closes it with a second click', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    expect(option('code').getAttribute('aria-expanded')).toBe('true');
    expect(option('code').getAttribute('aria-selected')).toBe('true');
    expect(option('Documents')).toBeDefined();
    await userEvent.click(option('code'));
    expect(option('code').getAttribute('aria-expanded')).toBe('false');
    expect(within(dialog()).queryByRole('treeitem', { name: 'tracker' })).toBeNull();
  });

  it('offers the folders that match while a path is typed, and completes the first with Tab', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '~/co');
    await waitFor(() => {
      expect(
        within(dialog())
          .getAllByRole('treeitem')
          .map((row) => row.textContent),
      ).toEqual(['code']);
    });
    await userEvent.tab();
    expect(pathField().value).toBe(`${userHome}/code/`);
    expect(document.activeElement).toBe(pathField());
    expect(await within(dialog()).findByRole('treeitem', { name: 'tracker' })).toBeDefined();
    await userEvent.type(pathField(), 'no{ArrowDown}{Enter}');
    await waitFor(() => {
      expect(
        within(dialog()).getByText(`${userHome}/code/notes does not exist yet.`),
      ).toBeDefined();
    });
  });

  it('takes a typed name without a slash as a folder inside the chosen one', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), 'code{Enter}');
    await waitForListingOf(`${userHome}/code`);
  });

  it('picks a path typed to the end with Choose this folder, without Enter first', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '~/code');
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Choose this folder' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe(
      `${userHome}/code`,
    );
  });

  it('creates a folder inside the chosen one and chooses it', async () => {
    const made = `${userHome}/code/shop`;
    client.createFolder.mockImplementation((path: string) => {
      disk.set(path, listingOf(path, []));
      disk.set(`${userHome}/code`, listingOf(`${userHome}/code`, ['notes', 'shop', 'tracker']));
      return Promise.resolve(disk.get(path));
    });
    renderForm();
    await openFolderRow(1);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    await userEvent.click(within(dialog()).getByRole('button', { name: 'New folder' }));
    const name = within(dialog()).getByRole('textbox', {
      name: `Name of the new folder in ${userHome}/code`,
    });
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, 'shop{Enter}');
    expect(client.createFolder).toHaveBeenCalledWith(made);
    await waitForListingOf(made);
    expect(option('shop').getAttribute('aria-selected')).toBe('true');
    expect(client.createSpace).not.toHaveBeenCalled();
  });

  it('leaves the name field with Escape, not the picker, and shows why a folder was not created', async () => {
    client.createFolder.mockRejectedValue(new Error('/x already exists'));
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    const start = within(dialog()).getByRole('button', { name: 'New folder' });
    await userEvent.click(start);
    await userEvent.keyboard('x{Enter}');
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('/x already exists');
    await userEvent.keyboard('{Escape}');
    expect(within(dialog()).queryByRole('textbox', { name: /^Name of the new/ })).toBeNull();
  });

  it('picks a typed folder with a second Enter, even with recent folders listed', async () => {
    client.listRecentFolders.mockResolvedValue(['/srv']);
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '~/code{Enter}');
    await waitForListingOf(`${userHome}/code`);
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe(
      `${userHome}/code`,
    );
  });

  it('picks a typed missing folder with a second Enter, even with recent folders listed', async () => {
    client.listRecentFolders.mockResolvedValue(['/srv']);
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '~/fresh{Enter}');
    expect(await within(dialog()).findByText('~/fresh does not exist yet.')).toBeDefined();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe('~/fresh');
  });

  it('closes on Escape without changing the row or closing the form', async () => {
    const { onCancel } = renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe(
      'Choose a folder…',
    );
  });

  it('goes to a typed path on Enter and picks it even when it does not exist yet', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '~/code{Enter}');
    await waitForListingOf(`${userHome}/code`);
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '~/fresh{Enter}');
    expect(await within(dialog()).findByText('~/fresh does not exist yet.')).toBeDefined();
    expect(screen.getByRole('form', { name: 'New space' })).toBeDefined();
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Choose this folder' }));
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe('~/fresh');
    expect(await within(form()).findByText('Will be created')).toBeDefined();
  });

  it('opens on the folder already in the row, with the folders above it open', async () => {
    renderForm();
    await openFolderRow(1);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    await userEvent.click(option('tracker'));
    await waitForListingOf(`${userHome}/code/tracker`);
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Choose this folder' }));
    await openFolderRow(1);
    await waitForListingOf(`${userHome}/code/tracker`);
    expect(option('notes')).toBeDefined();
    expect(option('tracker').getAttribute('aria-selected')).toBe('true');
  });

  it('says when the board cut a long folder list', async () => {
    client.listFolders.mockResolvedValue(listingOf('/big', ['a'], true));
    renderForm();
    await openFolderRow(1);
    expect(await within(dialog()).findByText('Showing the first 1000 folders only.')).toBeDefined();
  });

  it('shows why a folder could not be listed', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    client.listFolders.mockRejectedValue(new Error("/root cannot be read by the board's user"));
    await userEvent.clear(pathField());
    await userEvent.type(pathField(), '/root{Enter}');
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      "/root cannot be read by the board's user",
    );
  });

  it('fills the screen with a Close button on a phone', async () => {
    emulateScreenWidth(390);
    renderForm();
    await openFolderRow(1);
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(form()).toBeDefined();
  });
});
