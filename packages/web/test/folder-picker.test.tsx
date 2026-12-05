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
const option = (name: string) => within(dialog()).getByRole('option', { name });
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
  await within(dialog()).findAllByRole('option');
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
        .getAllByRole('option')
        .map((row) => row.textContent),
    ).toEqual(['code', 'Documents']);
  });

  it('shows hidden folders once Show hidden is on', async () => {
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    expect(client.listFolders).toHaveBeenLastCalledWith('~', false);
    await userEvent.click(within(dialog()).getByRole('checkbox', { name: 'Show hidden' }));
    expect(await within(dialog()).findByRole('option', { name: '.config' })).toBeDefined();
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
        .getAllByRole('option')
        .map((row) => row.textContent),
    ).toEqual(recent.slice(1, 9));
    await userEvent.click(option('/srv/app-3'));
    expect(within(form()).getByRole('button', { name: /^Folder 2:/ }).textContent).toBe(
      '/srv/app-3',
    );
  });

  it('moves through the list with the arrow keys, opening a folder or picking a recent one with Enter', async () => {
    client.listRecentFolders.mockResolvedValue(['/srv']);
    renderForm();
    await openFolderRow(1);
    await waitForListingOf(userHome);
    expect(document.activeElement).toBe(pathField());
    expect(within(dialog()).queryByRole('option', { selected: true })).toBeNull();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(option('code').getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{Enter}');
    await waitForListingOf(`${userHome}/code`);
    expect(within(dialog()).queryByRole('option', { selected: true })).toBeNull();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{ArrowUp}{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form()).getByRole('button', { name: /^Folder 1:/ }).textContent).toBe('/srv');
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

  it('keeps notes about the folder outside the list of choices', async () => {
    renderForm();
    await openFolderRow(1);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    await userEvent.click(option('tracker'));
    await waitForListingOf(`${userHome}/code/tracker`);
    const note = within(dialog()).getByText('No folders inside.');
    expect(note.closest('[role="listbox"]')).toBeNull();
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

  it('opens in the parent of the folder already in the row, on that folder', async () => {
    renderForm();
    await openFolderRow(1);
    await userEvent.click(option('code'));
    await waitForListingOf(`${userHome}/code`);
    await userEvent.click(option('tracker'));
    await waitForListingOf(`${userHome}/code/tracker`);
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Choose this folder' }));
    await openFolderRow(1);
    expect(client.listFolders).toHaveBeenLastCalledWith(`${userHome}/code`, false);
    await waitForListingOf(`${userHome}/code`);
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
    client.listFolders.mockRejectedValueOnce(new Error("/root cannot be read by the board's user"));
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
