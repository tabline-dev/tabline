import { readFileSync } from 'node:fs';
import { act, render } from '@testing-library/react';
import type { PlanItem } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanChecklist } from '../src/components/PlanChecklist.tsx';
import { DoneHighlights, doneHighlightHoldMs } from '../src/workbench/done-highlights.ts';
import { emulateReducedMotion } from './screen-width.ts';
import { noSubstepActions } from './substep-actions.ts';

const stylesheet = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

const openedAt = Date.parse('2026-12-11T10:00:00.000Z');

function step(id: number, text: string, overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    id,
    cardId: 1,
    listId: 1,
    position: id,
    text,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    doneUnseen: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
    ...overrides,
  };
}

function doneStep(id: number, text: string): PlanItem {
  return step(id, text, {
    done: true,
    doneAt: new Date(openedAt).toISOString(),
    doneBy: 'user',
    doneUnseen: true,
  });
}

const handlers = {
  sendable: false,
  onSetStatus: vi.fn(),
  onSend: vi.fn(),
  onAsk: vi.fn(() => Promise.resolve()),
  onAskSteps: vi.fn(() => Promise.resolve()),
  onToggle: vi.fn(),
  onAdd: vi.fn(() => Promise.resolve()),
  onRename: vi.fn(),
  onMove: vi.fn(),
  onDelete: vi.fn(),
  onToggleSteps: vi.fn(),
  onSetStepStatuses: vi.fn(),
  substepActions: noSubstepActions(),
  onDeleteSteps: vi.fn(),
};

type ObserverCallback = (entries: readonly Partial<IntersectionObserverEntry>[]) => void;

const observers: { callback: ObserverCallback; targets: Element[] }[] = [];

class FakeIntersectionObserver {
  readonly #record: { callback: ObserverCallback; targets: Element[] };
  constructor(callback: ObserverCallback) {
    this.#record = { callback, targets: [] };
    observers.push(this.#record);
  }
  observe(target: Element) {
    this.#record.targets.push(target);
  }
  unobserve(target: Element) {
    this.#record.targets = this.#record.targets.filter((each) => each !== target);
  }
  disconnect() {
    this.#record.targets = [];
  }
}

function showRow(row: Element, ratio: number, visibleHeight = 0) {
  act(() => {
    for (const observer of observers.filter((each) => each.targets.includes(row))) {
      observer.callback([
        {
          target: row,
          isIntersecting: ratio > 0,
          intersectionRatio: ratio,
          intersectionRect: DOMRectReadOnly.fromRect({ height: visibleHeight }),
        },
      ]);
    }
  });
}

let pageVisibility: DocumentVisibilityState = 'visible';

function setPageVisibility(state: DocumentVisibilityState) {
  pageVisibility = state;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function rowOf(container: HTMLElement, id: number): Element {
  const row = container.querySelector(`[data-step-id="${String(id)}"]`);
  if (row === null) throw new Error(`no step ${String(id)}`);
  return row;
}

function highlightOf(container: HTMLElement, id: number) {
  return rowOf(container, id).querySelector('.step-just-done');
}

function renderPlan(highlights: DoneHighlights, items: readonly PlanItem[]) {
  const onDoneSeen = vi.fn();
  const rendered = render(
    <PlanChecklist
      items={items}
      {...handlers}
      doneHighlights={highlights}
      onDoneSeen={onDoneSeen}
    />,
  );
  return {
    onDoneSeen,
    container: rendered.container,
    unmount: rendered.unmount,
    show: (next: readonly PlanItem[]) => {
      rendered.rerender(
        <PlanChecklist
          items={next}
          {...handlers}
          doneHighlights={highlights}
          onDoneSeen={onDoneSeen}
        />,
      );
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: openedAt + 60_000 });
  observers.length = 0;
  pageVisibility = 'visible';
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => pageVisibility,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  emulateReducedMotion(false);
});

describe('the just done highlight', () => {
  it('plays on a step done while the board is open once its row is half visible, holding 15 seconds', () => {
    const highlights = new DoneHighlights();
    const { container, show } = renderPlan(highlights, [step(1, 'Patch')]);
    show([doneStep(1, 'Patch')]);
    expect(highlightOf(container, 1)).toBeNull();
    showRow(rowOf(container, 1), 0.6);
    expect(highlightOf(container, 1)).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(doneHighlightHoldMs - 100);
    });
    expect(highlightOf(container, 1)).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(highlightOf(container, 1)).toBeNull();
  });

  it('waits while less than half of the row is visible and plays when it scrolls into view', () => {
    const highlights = new DoneHighlights();
    const { container, show } = renderPlan(highlights, [step(1, 'Patch')]);
    show([doneStep(1, 'Patch')]);
    showRow(rowOf(container, 1), 0.3);
    expect(highlightOf(container, 1)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    showRow(rowOf(container, 1), 0.8);
    expect(highlightOf(container, 1)).not.toBeNull();
  });

  it('waits while the page is hidden and plays when the page comes back with the row in view', () => {
    const highlights = new DoneHighlights();
    const { container, show } = renderPlan(highlights, [step(1, 'Patch')]);
    setPageVisibility('hidden');
    show([doneStep(1, 'Patch')]);
    showRow(rowOf(container, 1), 1);
    expect(highlightOf(container, 1)).toBeNull();
    setPageVisibility('visible');
    expect(highlightOf(container, 1)).not.toBeNull();
  });

  it('plays only once for a step, even when its row is shown again', () => {
    const highlights = new DoneHighlights();
    const first = renderPlan(highlights, [step(1, 'Patch')]);
    first.show([doneStep(1, 'Patch')]);
    showRow(rowOf(first.container, 1), 1);
    act(() => {
      vi.advanceTimersByTime(doneHighlightHoldMs + 2_000);
    });
    showRow(rowOf(first.container, 1), 0);
    showRow(rowOf(first.container, 1), 1);
    expect(highlightOf(first.container, 1)).toBeNull();
    const second = renderPlan(highlights, [doneStep(1, 'Patch')]);
    showRow(rowOf(second.container, 1), 1);
    expect(highlightOf(second.container, 1)).toBeNull();
  });

  it('plays on a step done hours ago that the board has not shown yet, after a reload too', () => {
    const { container } = renderPlan(new DoneHighlights(), [doneStep(1, 'Patch')]);
    act(() => {
      vi.advanceTimersByTime(9 * 3_600_000);
    });
    showRow(rowOf(container, 1), 1);
    expect(highlightOf(container, 1)).not.toBeNull();
  });

  it('reports the step as shown after two seconds and plays on when the board takes note', () => {
    const highlights = new DoneHighlights();
    const { container, show, onDoneSeen } = renderPlan(highlights, [doneStep(1, 'Patch')]);
    showRow(rowOf(container, 1), 1);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(onDoneSeen).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1_100);
    });
    expect(onDoneSeen).toHaveBeenCalledExactlyOnceWith(1);
    show([{ ...doneStep(1, 'Patch'), doneUnseen: false }]);
    expect(highlightOf(container, 1)).not.toBeNull();
  });

  it('plays again when the row went away before the highlight had shown for two seconds', () => {
    const highlights = new DoneHighlights();
    const first = renderPlan(highlights, [step(1, 'Patch')]);
    first.show([doneStep(1, 'Patch')]);
    showRow(rowOf(first.container, 1), 1);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    first.unmount();
    const second = renderPlan(highlights, [doneStep(1, 'Patch')]);
    showRow(rowOf(second.container, 1), 1);
    expect(highlightOf(second.container, 1)).not.toBeNull();
  });

  it('counts as played once the highlight has shown for two seconds, even if the row goes away', () => {
    const highlights = new DoneHighlights();
    const first = renderPlan(highlights, [step(1, 'Patch')]);
    first.show([doneStep(1, 'Patch')]);
    showRow(rowOf(first.container, 1), 1);
    act(() => {
      vi.advanceTimersByTime(2_100);
    });
    first.unmount();
    const second = renderPlan(highlights, [doneStep(1, 'Patch')]);
    showRow(rowOf(second.container, 1), 1);
    expect(highlightOf(second.container, 1)).toBeNull();
  });

  it('plays on a row taller than the screen once it fills a good part of the screen', () => {
    const highlights = new DoneHighlights();
    const { container, show } = renderPlan(highlights, [step(1, 'Patch')]);
    show([doneStep(1, 'Patch')]);
    showRow(rowOf(container, 1), 0.3, window.innerHeight * 0.2);
    expect(highlightOf(container, 1)).toBeNull();
    showRow(rowOf(container, 1), 0.3, window.innerHeight * 0.45);
    expect(highlightOf(container, 1)).not.toBeNull();
  });

  it('does not play on a done step the board has shown before', () => {
    const { container } = renderPlan(new DoneHighlights(), [
      { ...doneStep(1, 'Patch'), doneUnseen: false },
    ]);
    showRow(rowOf(container, 1), 1);
    expect(highlightOf(container, 1)).toBeNull();
  });

  it('holds a still highlight for 15 seconds when the user prefers reduced motion', () => {
    emulateReducedMotion(true);
    const highlights = new DoneHighlights();
    const { container, show } = renderPlan(highlights, [step(1, 'Patch')]);
    show([doneStep(1, 'Patch')]);
    showRow(rowOf(container, 1), 1);
    expect(highlightOf(container, 1)?.getAttribute('data-motion')).toBe('reduced');
    act(() => {
      vi.advanceTimersByTime(doneHighlightHoldMs - 100);
    });
    expect(highlightOf(container, 1)).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(highlightOf(container, 1)).toBeNull();
  });

  it('plays with motion otherwise', () => {
    const highlights = new DoneHighlights();
    const { container } = renderPlan(highlights, [doneStep(1, 'Patch')]);
    showRow(rowOf(container, 1), 1);
    expect(highlightOf(container, 1)?.getAttribute('data-motion')).toBe('full');
  });

  it('keeps the done time clear of the highlight border', () => {
    expect(stylesheet).toMatch(/\.step-done-time\s*\{[^}]*padding-right:\s*6px/);
  });
});
