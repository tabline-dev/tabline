import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NotesFeed } from '../src/components/NotesFeed.tsx';

describe('NotesFeed', () => {
  it('clears the note field once the note was added', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, '  Seen on iOS  ');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('Seen on iOS');
    await waitFor(() => {
      expect((field as HTMLTextAreaElement).value).toBe('');
    });
  });

  it('keeps the typed note when adding it fails', async () => {
    const onAdd = vi.fn(() => Promise.reject(new Error('offline')));
    render(<NotesFeed notes={[]} onAdd={onAdd} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalled();
    });
    expect((field as HTMLTextAreaElement).value).toBe('Seen on iOS');
  });
});
