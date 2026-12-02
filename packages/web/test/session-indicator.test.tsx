import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SessionIndicator } from '../src/components/SessionIndicator.tsx';
import { type GroupName, groupOrder } from '../src/workbench/groups.ts';

function indicatorOf(group: GroupName): HTMLElement {
  const { container } = render(<SessionIndicator group={group} />);
  const indicator = container.firstElementChild;
  if (!(indicator instanceof HTMLElement)) throw new Error('no indicator');
  return indicator;
}

describe('SessionIndicator', () => {
  it('draws a spinner for a working session', () => {
    expect(indicatorOf('working').classList.contains('indicator-spinner')).toBe(true);
  });

  it('draws a breathing dot for a session that needs you', () => {
    expect(indicatorOf('needs-you').classList.contains('indicator-breathing')).toBe(true);
  });

  it('draws the same still dot for idle and backlog cards', () => {
    expect(indicatorOf('idle').className).toBe(indicatorOf('backlog').className);
    expect(indicatorOf('idle').classList.contains('indicator-still')).toBe(true);
  });

  it('draws a hollow circle for a done card', () => {
    expect(indicatorOf('done').classList.contains('indicator-hollow')).toBe(true);
  });

  it('hides itself from assistive technology', () => {
    for (const group of groupOrder) {
      expect(indicatorOf(group).getAttribute('aria-hidden')).toBe('true');
    }
  });
});
