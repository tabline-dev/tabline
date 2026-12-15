import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SessionIndicator, stateNameOf } from '../src/components/SessionIndicator.tsx';
import type { GroupName } from '../src/workbench/groups.ts';

const everyGroup: readonly GroupName[] = [
  'needs-you',
  'working',
  'paused',
  'ready',
  'idle',
  'backlog',
  'done',
];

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

  it('draws an orange question mark for a session that asks you', () => {
    const indicator = indicatorOf('needs-you');
    expect(indicator.classList.contains('indicator-asking')).toBe(true);
    expect(indicator.querySelector('svg circle')).not.toBeNull();
    expect(indicator.textContent).toBe('');
  });

  it('draws a check for a session whose turn is done', () => {
    const indicator = indicatorOf('ready');
    expect(indicator.classList.contains('indicator-ready')).toBe(true);
    expect(indicator.querySelector('svg')).not.toBeNull();
  });

  it('draws a different mark for each group except idle and backlog', () => {
    const marks = everyGroup
      .filter((group) => group !== 'backlog')
      .map((group) => indicatorOf(group).className);
    expect(new Set(marks).size).toBe(marks.length);
  });

  it('draws the same still dot for idle and backlog cards', () => {
    expect(indicatorOf('idle').className).toBe(indicatorOf('backlog').className);
    expect(indicatorOf('idle').classList.contains('indicator-still')).toBe(true);
  });

  it('draws a hollow circle for a done card', () => {
    expect(indicatorOf('done').classList.contains('indicator-hollow')).toBe(true);
  });

  it('hides itself from assistive technology', () => {
    for (const group of everyGroup) {
      expect(indicatorOf(group).getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('shows how many agents are at work beside the mark', () => {
    render(<SessionIndicator group="working" agents={3} />);
    expect(screen.getByTitle('3 agents at work').textContent).toBe('3');
    expect(stateNameOf('working', 1)).toBe('working, 1 agent at work');
  });

  it('shows the mark alone when no agent is', () => {
    expect(indicatorOf('working').textContent).toBe('');
    expect(stateNameOf('working')).toBe('working');
  });
});
