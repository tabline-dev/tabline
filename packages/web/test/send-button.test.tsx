import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SendButton } from '../src/components/SendButton.tsx';

describe('SendButton', () => {
  it('draws an outline send icon with the stroke of the other line icons', () => {
    render(<SendButton label="Add step" />);
    const icon = screen.getByRole('button', { name: 'Add step' }).querySelector('svg');
    expect(icon?.classList.contains('send-icon')).toBe(true);
    expect(icon?.getAttribute('fill')).toBe('none');
    expect(icon?.getAttribute('stroke')).toBe('currentColor');
    expect(icon?.getAttribute('stroke-width')).toBe('1.6');
    expect(icon?.querySelector('[fill]:not([fill="none"])')).toBeNull();
  });

  it('marks itself as an outline button rather than a filled submit', () => {
    render(<SendButton label="Write a note" />);
    const button = screen.getByRole('button', { name: 'Write a note' });
    expect(button.classList.contains('compose-send')).toBe(true);
    expect(button.classList.contains('compose-send-outline')).toBe(true);
  });
});
