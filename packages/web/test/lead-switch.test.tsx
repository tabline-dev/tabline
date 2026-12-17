import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { boardIcon, LeadSwitch, phoneIcon } from '../src/components/LeadSwitch.tsx';

const stylesheet = readFileSync('packages/web/src/styles.css', 'utf8');

function renderSwitch(checked: boolean) {
  const onChange = vi.fn();
  render(
    <LeadSwitch
      label="Remote access"
      from={boardIcon}
      to={phoneIcon}
      checked={checked}
      onChange={onChange}
    />,
  );
  return { onChange, control: screen.getByRole('switch', { name: 'Remote access' }) };
}

describe('LeadSwitch', () => {
  it.each([
    { checked: true, state: 'Remote access is on' },
    { checked: false, state: 'Remote access is off' },
  ])('says in words: $state', ({ checked, state }) => {
    const { control } = renderSwitch(checked);
    expect(control.getAttribute('aria-checked')).toBe(String(checked));
    expect(screen.getByText(state)).toBeDefined();
  });

  it('asks for the opposite state when pressed', () => {
    const { onChange, control } = renderSwitch(true);
    fireEvent.click(control);
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe('the sidebar beside an accented block', () => {
  it('has no line of its own, so it runs into the block', () => {
    expect(stylesheet).toMatch(/\.panel-page-docked\) > \.category-nav \{\s*border-right: none;/);
  });

  it('is still set apart from the blocks of another colour', () => {
    expect(stylesheet).toMatch(
      /\.remote-block-at-edge:not\(\.remote-block-accented\) \{\s*border-left: 1px solid/,
    );
  });
});
