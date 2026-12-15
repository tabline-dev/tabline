import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/client.ts', () => ({ createCardForSession: vi.fn() }));
vi.mock('../src/components/CardEditor.tsx', () => ({ CardEditor: () => null }));

const { SessionsView } = await import('../src/components/SessionsView.tsx');

let containerWidth = 1400;

function viewOf() {
  return (
    <SessionsView
      hidden={false}
      tabs={{ open: [], active: null }}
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
        summary: null,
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
