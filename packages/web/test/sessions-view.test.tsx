import { act, render, screen } from '@testing-library/react';
import type { CardSummary } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';

const { markReplySeen } = vi.hoisted(() => ({
  markReplySeen: vi.fn<(sessionId: string) => Promise<unknown>>(),
}));

vi.mock('../src/api/client.ts', () => ({ createCardForSession: vi.fn(), markReplySeen }));
vi.mock('../src/components/CardEditor.tsx', () => ({ CardEditor: () => null }));

const { SessionsView } = await import('../src/components/SessionsView.tsx');

let containerWidth = 1400;

interface ViewOptions {
  readonly hidden?: boolean;
  readonly openCard?: CardSummary;
}

function viewOf({ hidden = false, openCard }: ViewOptions = {}) {
  return (
    <SessionsView
      hidden={hidden}
      tabs={
        openCard === undefined
          ? { open: [], active: null }
          : { open: [openCard.card.id], active: openCard.card.id }
      }
      sessions={[]}
      projects={[]}
      userHome={null}
      spaceId={null}
      openedByUser={new Set()}
      editorTabOf={(cardId) => ({
        cardId,
        title: null,
        projectName: null,
        group: null,
        summary: openCard?.card.id === cardId ? openCard : null,
      })}
      editorTakesFocus={false}
      tabFocusRequest={0}
      someoneWaits={false}
      onOpenWaiting={vi.fn()}
      onActivate={vi.fn()}
      onOpenCard={vi.fn()}
      onClose={vi.fn()}
      onMissing={vi.fn()}
      onAddSession={vi.fn()}
      onOpenCardPicker={vi.fn()}
      onMove={vi.fn()}
      onSessionRefusal={vi.fn()}
    />
  );
}

const panelWidth = () => screen.getByRole('complementary', { name: 'Explorer' }).style.width;

describe('SessionsView Explorer width', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('tracker.explorerWidth', '560');
    containerWidth = 1400;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ width: containerWidth, left: 0 }) as DOMRect,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the stored width when the window is wide', () => {
    render(viewOf());
    expect(panelWidth()).toBe('560px');
  });

  it('shrinks on a narrow window, keeps the stored width and grows back on resize', () => {
    containerWidth = 700;
    render(viewOf());
    expect(panelWidth()).toBe('340px');
    expect(localStorage.getItem('tracker.explorerWidth')).toBe('560');
    containerWidth = 1400;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(panelWidth()).toBe('560px');
  });

  it('follows a window shrinking after it was shown', () => {
    render(viewOf());
    containerWidth = 600;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(panelWidth()).toBe('240px');
  });
});

describe('SessionsView and a finished reply', () => {
  const finished = summaryOf(3, { title: 'Landing', sessionState: 'done', sessionId: 's3' });

  beforeEach(() => {
    markReplySeen.mockReset();
    markReplySeen.mockResolvedValue({});
  });

  it('marks the reply seen when the open tab shows a session that just finished', () => {
    render(viewOf({ openCard: finished }));
    expect(markReplySeen.mock.calls).toEqual([['s3']]);
  });

  it('keeps the reply unseen while the sessions view is hidden behind another view', () => {
    render(viewOf({ hidden: true, openCard: finished }));
    expect(markReplySeen).not.toHaveBeenCalled();
  });
});
