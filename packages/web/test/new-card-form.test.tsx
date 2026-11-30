import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Project } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createCard } = vi.hoisted(() => ({ createCard: vi.fn() }));

vi.mock('../src/api/client.ts', () => ({ createCard }));

const { NewCardForm } = await import('../src/components/NewCardForm.tsx');

const projects: Project[] = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
  { id: 3, name: 'gamma', path: '/c' },
];

const projectSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: /Project/ });

describe('NewCardForm', () => {
  beforeEach(() => {
    createCard.mockReset();
  });

  it('creates the card in the chosen project, clears the title and reports the new card', async () => {
    createCard.mockResolvedValue({ card: { id: 42 } });
    const onCreated = vi.fn();
    render(<NewCardForm projects={projects} preferredProjectId={null} onCreated={onCreated} />);
    await userEvent.selectOptions(projectSelect(), '2');
    const title = screen.getByRole<HTMLInputElement>('textbox', { name: 'New card title' });
    await userEvent.type(title, '  Fix login  ');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(42);
    });
    expect(createCard).toHaveBeenCalledWith({ projectId: 2, title: 'Fix login' });
    expect(title.value).toBe('');
  });

  it('shows the error and keeps the title when creating the card fails', async () => {
    createCard.mockRejectedValue(new Error('The server answered 500'));
    const onCreated = vi.fn();
    render(<NewCardForm projects={projects} preferredProjectId={null} onCreated={onCreated} />);
    const title = screen.getByRole<HTMLInputElement>('textbox', { name: 'New card title' });
    await userEvent.type(title, 'Fix login');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(title.value).toBe('Fix login');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('asks for a project instead of showing the form when there are none', () => {
    render(<NewCardForm projects={[]} preferredProjectId={null} onCreated={vi.fn()} />);
    expect(screen.getByText(/Add a project or start/)).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'New card title' })).toBeNull();
  });

  it('offers the project of the header filter first', () => {
    render(<NewCardForm projects={projects} preferredProjectId={3} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('3');
  });

  it('follows the header project filter again after it changes', async () => {
    const { rerender } = render(
      <NewCardForm projects={projects} preferredProjectId={null} onCreated={vi.fn()} />,
    );
    await userEvent.selectOptions(projectSelect(), '3');
    expect(projectSelect().value).toBe('3');
    rerender(<NewCardForm projects={projects} preferredProjectId={2} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('2');
  });

  it('forgets the choice on every filter change, also when returning to an earlier filter', async () => {
    const { rerender } = render(
      <NewCardForm projects={projects} preferredProjectId={null} onCreated={vi.fn()} />,
    );
    await userEvent.selectOptions(projectSelect(), '3');
    rerender(<NewCardForm projects={projects} preferredProjectId={2} onCreated={vi.fn()} />);
    rerender(<NewCardForm projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('1');
  });

  it('keeps the chosen project while the filter stays the same', async () => {
    const { rerender } = render(
      <NewCardForm projects={projects} preferredProjectId={2} onCreated={vi.fn()} />,
    );
    await userEvent.selectOptions(projectSelect(), '3');
    rerender(<NewCardForm projects={projects} preferredProjectId={2} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('3');
  });

  it('says a title is needed instead of ignoring an empty submit', async () => {
    render(<NewCardForm projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    fireEvent.submit(screen.getByRole('button', { name: 'Create' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Enter a title for the card');
    expect(createCard).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: 'New card title' }), 'x');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
