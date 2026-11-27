import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EditableText } from '../src/components/EditableText.tsx';

describe('EditableText', () => {
  it('saves a changed value on Enter', async () => {
    const onSave = vi.fn();
    render(<EditableText value="Fix login" label="title" onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    const field = screen.getByRole('textbox', { name: 'title' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Fix login on Safari{Enter}');
    expect(onSave).toHaveBeenCalledWith('Fix login on Safari');
  });

  it('does not save when Escape cancels the edit', async () => {
    const onSave = vi.fn();
    render(<EditableText value="Fix login" label="title" onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'title' }), ' later{Escape}');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Edit title' }).textContent).toBe('Fix login');
  });

  it('does not save an unchanged value', async () => {
    const onSave = vi.fn();
    render(<EditableText value="Fix login" label="title" onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'title' }), '{Enter}');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the placeholder for an empty value', () => {
    render(
      <EditableText
        value=""
        label="description"
        placeholder="Add a description"
        onSave={() => undefined}
      />,
    );
    expect(screen.getByText('Add a description')).toBeDefined();
  });

  it('gives focus back to the text after Enter or Escape', async () => {
    render(<EditableText value="Fix login" label="title" onSave={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'title' }), '{Escape}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'title' }), '{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit title' }));
  });

  it('trims a single-line value and refuses to save it blank', async () => {
    const onSave = vi.fn();
    render(<EditableText value="Fix login" label="title" onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    const field = screen.getByRole('textbox', { name: 'title' });
    await userEvent.clear(field);
    await userEvent.type(field, '   {Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'title' }), '  {Enter}');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves when the field loses focus', async () => {
    const onSave = vi.fn();
    render(<EditableText value="Fix login" label="title" onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'title' }), '!');
    await userEvent.tab();
    expect(onSave).toHaveBeenCalledWith('Fix login!');
  });
});
