import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LeadActionFace, LeadValue } from '../src/components/LeadBlock.tsx';
import { boardIcon, LeadSwitch, phoneIcon } from '../src/components/LeadSwitch.tsx';
import type { StatusTone } from '../src/workbench/remote-status.ts';

const stylesheet = readFileSync('packages/web/src/styles.css', 'utf8');

function renderSwitch(checked: boolean, link: StatusTone = 'on') {
  const onChange = vi.fn();
  render(
    <LeadSwitch
      label="Remote access"
      link={link}
      from={{ icon: boardIcon, title: 'This board' }}
      to={{ icon: phoneIcon, title: 'Your devices' }}
      checked={checked}
      onChange={onChange}
    />,
  );
  return { onChange, control: screen.getByRole('switch', { name: 'Remote access' }) };
}

describe('LeadSwitch', () => {
  it('carries no captions, only names for screen readers', () => {
    const { control } = renderSwitch(true);
    expect(control.parentElement?.textContent).toBe('');
    expect(screen.getByRole('img', { name: 'This board' })).toBeDefined();
    expect(screen.getByRole('img', { name: 'Your devices' })).toBeDefined();
  });

  it.each([true, false])('tells a screen reader whether it is switched on: %s', (checked) => {
    expect(renderSwitch(checked).control.getAttribute('aria-checked')).toBe(String(checked));
  });

  it.each(['problem', 'pending'] as const)(
    'does not look connected while the link is %s',
    (link) => {
      const { control } = renderSwitch(true, link);
      expect(control.getAttribute('aria-checked')).toBe('true');
      expect(control.parentElement?.dataset['link']).toBe(link);
    },
  );

  it('breaks the line only when the link is broken', () => {
    const broken = renderSwitch(true, 'problem').control.parentElement;
    expect(broken?.querySelectorAll('.lead-break')).toHaveLength(1);
    cleanup();
    expect(renderSwitch(true).control.parentElement?.querySelector('.lead-break')).toBeNull();
  });

  it('shows no trouble with the link once switched off', () => {
    const { control } = renderSwitch(false, 'problem');
    expect(control.parentElement?.dataset['link']).toBe('off');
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

describe('the pointer over the switch', () => {
  const movement =
    /@media \(prefers-reduced-motion: no-preference\) \{\s*\.lead-link\[data-link[\s\S]*?\n\}/.exec(
      stylesheet,
    )?.[0] ?? '';

  it('moves the line, and only where motion is welcome', () => {
    expect(movement).toContain('animation: lead-signal');
    expect(stylesheet.replace(movement, '')).not.toMatch(/animation: lead-/);
  });
});

describe('the value under the scheme', () => {
  it('shows no title, only a name for screen readers', () => {
    render(
      <LeadValue icon={phoneIcon} label="Board address">
        relay.example.com
      </LeadValue>,
    );
    const value = screen.getByRole('group', { name: 'Board address' });
    expect(value.textContent).toBe('relay.example.com');
  });

  it('names its actions in words beside their icons', () => {
    render(
      <LeadValue
        icon={phoneIcon}
        label="Account"
        actions={
          <button type="button">
            <LeadActionFace icon={phoneIcon} word="Sign out" />
          </button>
        }
      >
        @ada
      </LeadValue>,
    );
    expect(screen.getByRole('button', { name: 'Sign out' }).textContent).toBe('Sign out');
  });
});
