import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { isSessionIcon } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { SessionIconPicker } from '../src/components/SessionIconPicker.tsx';
import { readySessionIcons } from '../src/workbench/session-icon.ts';

function renderPicker(icon: string | null = null) {
  const onChange = vi.fn();
  render(<SessionIconPicker icon={icon} onChange={onChange} />);
  return onChange;
}

const option = (number: number) =>
  screen.getByRole('button', {
    name: `Icon ${String(number)} ${readySessionIcons[number - 1] ?? ''}`,
  });
const anyEmoji = () => screen.getByRole('textbox', { name: 'Any emoji' });

describe('SessionIconPicker', () => {
  it('offers about thirty ready emoji, each named by its number and the emoji', () => {
    renderPicker();
    expect(readySessionIcons.length).toBeGreaterThanOrEqual(30);
    expect(screen.getByRole('group', { name: 'Ready icons' })).toBeDefined();
    expect(option(1).textContent).toBe(readySessionIcons[0]);
    expect(option(30)).toBeDefined();
  });

  it('offers only ready emoji the board accepts as an icon', () => {
    expect(readySessionIcons.filter((emoji) => !isSessionIcon(emoji))).toEqual([]);
  });

  it('picks a ready emoji on click', async () => {
    const onChange = renderPicker();
    await userEvent.click(option(2));
    expect(onChange).toHaveBeenCalledWith(readySessionIcons[1]);
  });

  it('marks the icon the session has', () => {
    renderPicker(readySessionIcons[3]);
    expect(option(4).getAttribute('aria-pressed')).toBe('true');
    expect(option(1).getAttribute('aria-pressed')).toBe('false');
  });

  it('moves through the grid with the arrow keys and picks with Enter', async () => {
    const onChange = renderPicker();
    await userEvent.tab();
    expect(document.activeElement).toBe(option(1));
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(option(3));
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(option(9));
    await userEvent.keyboard('{ArrowLeft}{ArrowUp}');
    expect(document.activeElement).toBe(option(2));
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(option(readySessionIcons.length));
    await userEvent.keyboard('{Home}{Enter}');
    expect(onChange).toHaveBeenCalledWith(readySessionIcons[0]);
  });

  it('stays put on ArrowDown in the last row and on ArrowUp in the first row', async () => {
    renderPicker();
    await userEvent.tab();
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(option(1));
    await userEvent.keyboard('{End}{ArrowLeft}{ArrowDown}');
    expect(document.activeElement).toBe(option(readySessionIcons.length - 1));
  });

  it('keeps one ready emoji in the tab order, the current one when the session has it', async () => {
    renderPicker(readySessionIcons[4]);
    await userEvent.tab();
    expect(document.activeElement).toBe(option(5));
  });

  it('takes any single emoji typed or pasted into the field', async () => {
    const onChange = renderPicker();
    await userEvent.type(anyEmoji(), ' 🦄 {Enter}');
    expect(onChange).toHaveBeenCalledWith('🦄');
    expect(anyEmoji()).toHaveProperty('value', '');
  });

  it('takes the typed emoji from the Use button', async () => {
    const onChange = renderPicker();
    await userEvent.type(anyEmoji(), '👩‍💻');
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(onChange).toHaveBeenCalledWith('👩‍💻');
  });

  it('refuses anything but a single emoji and says why', async () => {
    const onChange = renderPicker();
    await userEvent.type(anyEmoji(), 'ab{Enter}');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a single emoji.');
    expect(anyEmoji().getAttribute('aria-invalid')).toBe('true');
    await userEvent.clear(anyEmoji());
    await userEvent.type(anyEmoji(), '🚀🧪{Enter}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('removes the icon', async () => {
    const onChange = renderPicker('🦄');
    expect(screen.getByText('Current icon: 🦄')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Remove icon' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('offers no removal while the session has no icon', () => {
    renderPicker();
    expect(screen.getByRole('button', { name: 'Remove icon' })).toHaveProperty('disabled', true);
    expect(screen.getByText('No icon')).toBeDefined();
  });
});
