import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SpotlightStop, TourSpotlight } from '../src/components/TourSpotlight.tsx';

function placeTarget(name: string): HTMLElement {
  const element = document.createElement('button');
  element.dataset['tour'] = name;
  element.textContent = name;
  element.getBoundingClientRect = () => new DOMRect(100, 100, 80, 30);
  document.body.append(element);
  return element;
}

afterEach(() => {
  for (const element of document.querySelectorAll('[data-tour]')) element.remove();
});

const stopsOf = (...names: (string | null)[]): SpotlightStop[] =>
  names.map((target, index) => stopAt(index, target));

function stopAt(index: number, target: string | null): SpotlightStop {
  return {
    id: `stop-${String(index)}`,
    title: `Stop ${String(index + 1)}`,
    body: `About ${target ?? 'everything'}.`,
    target,
  };
}

function renderTour(stops: readonly SpotlightStop[], extra: { onEnter?: () => void } = {}) {
  const onSkip = vi.fn();
  const onFinish = vi.fn();
  const onEnter = vi.fn(extra.onEnter);
  render(
    <TourSpotlight
      stops={stops}
      onEnter={onEnter}
      onSkip={onSkip}
      onFinish={onFinish}
      targetWaitMs={100}
      pollMs={20}
    />,
  );
  return { onSkip, onFinish, onEnter };
}

const heading = () => screen.getByRole('dialog').querySelector('h2')?.textContent;

describe('TourSpotlight', () => {
  it('walks through the stops with Next and Back and finishes on the last', async () => {
    placeTarget('first');
    placeTarget('second');
    const { onFinish } = renderTour(stopsOf('first', 'second'));
    expect(await screen.findByText('1 of 2')).toBeDefined();
    expect(heading()).toBe('Stop 1');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(heading()).toBe('Stop 2');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toBe('Stop 1');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(onFinish).toHaveBeenCalledOnce();
  });

  it('lets the stop prepare the page before it looks for the target', async () => {
    const onEnter = () => {
      placeTarget('late');
    };
    renderTour(stopsOf('late'), { onEnter });
    await waitFor(() => {
      expect(document.querySelector('.tour-cutout')).not.toBeNull();
    });
  });

  it('cuts the target out of the dimmed page', async () => {
    placeTarget('first');
    renderTour(stopsOf('first'));
    await waitFor(() => {
      const cutout = document.querySelector<HTMLElement>('.tour-cutout');
      expect(cutout?.style.top).toBe('94px');
      expect(cutout?.style.width).toBe('92px');
    });
  });

  it('keeps the outline on the previous target until the next one shows up, then moves the same element', async () => {
    placeTarget('first');
    renderTour(stopsOf('first', 'late'));
    const outline = await waitFor(() => {
      const cutout = document.querySelector<HTMLElement>('.tour-cutout');
      if (cutout === null) throw new Error('No outline yet');
      return cutout;
    });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(document.querySelector('.tour-cutout')).toBe(outline);
    expect(outline.style.left).toBe('94px');
    const late = placeTarget('late');
    late.getBoundingClientRect = () => new DOMRect(300, 200, 80, 30);
    await waitFor(() => {
      expect(outline.style.left).toBe('294px');
    });
    expect(document.querySelector('.tour-cutout')).toBe(outline);
  });

  it('draws the first outline as a new element, not as the dimmed page resized', async () => {
    renderTour(stopsOf('late'));
    const dim = document.querySelector('.tour-dim');
    expect(dim).not.toBeNull();
    placeTarget('late');
    await waitFor(() => {
      expect(document.querySelector('.tour-cutout')).not.toBeNull();
    });
    expect(document.querySelector('.tour-cutout')).not.toBe(dim);
  });

  it('places the popover beside the column its stop names', async () => {
    placeTarget('first');
    const column = placeTarget('column');
    column.getBoundingClientRect = () => new DOMRect(0, 50, 400, 500);
    renderTour([{ ...stopAt(0, 'first'), beside: 'column' }]);
    await waitFor(() => {
      const popover = screen.getByRole('dialog');
      expect(popover.className).toContain('tour-popover-right');
      expect(popover.style.left).toBe('412px');
    });
  });

  it('skips the tour with Escape and with Skip tour', async () => {
    placeTarget('first');
    const { onSkip } = renderTour(stopsOf('first'));
    await screen.findByText('1 of 1');
    await userEvent.keyboard('{Escape}');
    expect(onSkip).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Skip tour' }));
    expect(onSkip).toHaveBeenCalledTimes(2);
  });

  it('moves with the arrow keys', async () => {
    placeTarget('first');
    placeTarget('second');
    renderTour(stopsOf('first', 'second'));
    await screen.findByText('1 of 2');
    await userEvent.keyboard('{ArrowRight}');
    expect(heading()).toBe('Stop 2');
    await userEvent.keyboard('{ArrowLeft}');
    expect(heading()).toBe('Stop 1');
  });

  it('keeps the focus in the popover', async () => {
    placeTarget('first');
    renderTour(stopsOf('first'));
    await screen.findByText('1 of 1');
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Finish' }));
    });
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Skip tour' }));
    act(() => {
      document.querySelector<HTMLElement>('[data-tour="first"]')?.focus();
    });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Finish' }));
  });

  it('skips a stop whose target never shows up', async () => {
    placeTarget('third');
    renderTour(stopsOf('first', 'missing', 'third'));
    placeTarget('first');
    await screen.findByText('1 of 3');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(heading()).toBe('Stop 3');
    });
  });

  it('centres a stop without a target over the dimmed page', async () => {
    renderTour(stopsOf(null));
    expect(await screen.findByText('About everything.')).toBeDefined();
    expect(document.querySelector('.tour-dim')).not.toBeNull();
    expect(document.querySelector('.tour-cutout')).toBeNull();
  });

  it('lets the target take a click when the stop waits for it, and moves on once it happened', async () => {
    const target = placeTarget('send');
    placeTarget('after');
    let sent = false;
    target.addEventListener('click', () => {
      sent = true;
    });
    const stops: SpotlightStop[] = [
      {
        ...stopAt(0, 'send'),
        watchForProgress: () => () => sent,
      },
      ...stopsOf(null, 'after').slice(1),
    ];
    renderTour(stops);
    await waitFor(() => {
      expect(document.querySelectorAll('.tour-blocker')).toHaveLength(4);
    });
    await userEvent.click(target);
    await waitFor(() => {
      expect(heading()).toBe('Stop 2');
    });
  });

  it('runs the extra action of a stop', async () => {
    placeTarget('remote');
    const run = vi.fn();
    renderTour([{ ...stopAt(0, 'remote'), action: { label: 'Set it up', run } }]);
    await userEvent.click(await screen.findByRole('button', { name: 'Set it up' }));
    expect(run).toHaveBeenCalledOnce();
  });

  it('shows the closing content of the last stop instead of the navigation', async () => {
    renderTour([{ ...stopAt(0, null), closing: <button type="button">Keep the demo</button> }]);
    expect(await screen.findByRole('button', { name: 'Keep the demo' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Finish' })).toBeNull();
  });
});
