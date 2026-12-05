import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FolderListing } from '@tracker/core/types';
import { expect } from 'vitest';

export function emptyListingAt(path: string): Promise<FolderListing | null> {
  return Promise.resolve(
    path.includes('fresh') ? null : { path, parent: null, truncated: false, folders: [] },
  );
}

function lastNameOf(path: string): string {
  return (
    path
      .split('/')
      .filter((name) => name !== '')
      .at(-1) ?? '/'
  );
}

export async function chooseFolder(field: HTMLElement, path: string): Promise<void> {
  await userEvent.click(field);
  const picker = await screen.findByRole('dialog', { name: 'Choose a folder' });
  const pathField = within(picker).getByRole('combobox', { name: 'Folder path' });
  await userEvent.clear(pathField);
  await userEvent.type(pathField, `${path}{Enter}`);
  await waitFor(() => {
    const here = picker.querySelector('[aria-current="location"]')?.textContent;
    const missing = within(picker).queryByText(`${path} does not exist yet.`);
    expect(here === lastNameOf(path) || missing !== null).toBe(true);
  });
  await userEvent.click(within(picker).getByRole('button', { name: 'Choose this folder' }));
}
