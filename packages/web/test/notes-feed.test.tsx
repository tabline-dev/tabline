import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NotesFeed } from '../src/components/NotesFeed.tsx';
import { dateTime } from '../src/time.ts';

describe('NotesFeed', () => {
  it('shows each note with its author, time and text', () => {
    const notes = [
      {
        id: 1,
        cardId: 1,
        author: 'user',
        body: 'Seen on iOS',
        createdAt: '2026-11-27T10:00:00.000Z',
      },
      {
        id: 2,
        cardId: 1,
        author: 'abcdef12-3456',
        body: 'Fixed it',
        createdAt: '2026-11-27T11:00:00.000Z',
      },
    ];
    render(<NotesFeed notes={notes} onAdd={vi.fn()} />);
    expect(screen.getByText(`You · ${dateTime(notes[0]?.createdAt ?? '')}`)).toBeDefined();
    expect(
      screen.getByText(`Session abcdef12 · ${dateTime(notes[1]?.createdAt ?? '')}`),
    ).toBeDefined();
    expect(screen.getByText('Seen on iOS')).toBeDefined();
    expect(screen.getByText('Fixed it')).toBeDefined();
    expect(screen.queryByText('No notes yet.')).toBeNull();
  });

  it('says there are no notes yet when the card has none', () => {
    render(<NotesFeed notes={[]} onAdd={vi.fn()} />);
    expect(screen.getByText('No notes yet.')).toBeDefined();
  });

  it('does not add a blank note', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).not.toHaveBeenCalled();
  });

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
