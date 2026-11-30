import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { addProject } = vi.hoisted(() => ({ addProject: vi.fn() }));

vi.mock('../src/api/client.ts', () => ({ addProject }));

const { ProjectPicker } = await import('../src/components/ProjectPicker.tsx');

const projects = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
];

describe('ProjectPicker', () => {
  beforeEach(() => {
    addProject.mockReset();
  });

  it('reports the chosen project and null for all projects', async () => {
    const onChange = vi.fn();
    render(<ProjectPicker projects={projects} projectId={null} onChange={onChange} />);
    const select = screen.getByRole('combobox', { name: 'Project' });
    await userEvent.selectOptions(select, '2');
    expect(onChange).toHaveBeenLastCalledWith(2);
    await userEvent.selectOptions(select, '');
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('adds the trimmed path, selects the new project and clears the field', async () => {
    addProject.mockResolvedValue({ id: 9, name: 'gamma', path: '/g' });
    const onChange = vi.fn();
    render(<ProjectPicker projects={projects} projectId={null} onChange={onChange} />);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Project path' });
    await userEvent.type(field, ' /g ');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(9);
    });
    expect(addProject).toHaveBeenCalledWith('/g');
    expect(field.value).toBe('');
  });

  it('shows the error and keeps the path when adding the project fails', async () => {
    addProject.mockRejectedValue(new Error('Not a directory'));
    const onChange = vi.fn();
    render(<ProjectPicker projects={projects} projectId={null} onChange={onChange} />);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Project path' });
    await userEvent.type(field, '/nope');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not a directory');
    expect(field.value).toBe('/nope');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says a path is needed instead of ignoring an empty submit', async () => {
    render(<ProjectPicker projects={[]} projectId={null} onChange={vi.fn()} />);
    fireEvent.submit(screen.getByRole('button', { name: 'Add' }), {});
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter the path of a project folder',
    );
    expect(addProject).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Project path' }), '/');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
