import { render } from '@testing-library/react';
import type { CardSummary, Project, SessionSummary } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const indicator = vi.hoisted(() => ({ renders: 0 }));

vi.mock('../src/api/client.ts', () => ({
  createCardForSession: vi.fn(),
  resumeMachineSession: vi.fn(),
  listMachineSessions: vi.fn(),
}));
vi.mock('../src/components/SessionIndicator.tsx', () => ({
  stateNameOf: () => 'working',
  groupStateNames: {},
  SessionIndicator: () => {
    indicator.renders += 1;
    return null;
  },
}));

const { SessionExplorer } = await import('../src/components/SessionExplorer.tsx');

const projects: readonly Project[] = [{ id: 1, name: 'tracker', path: '/home/someone/tracker' }];

const cards = (): readonly CardSummary[] => [
  summaryOf(1, { title: 'One', sessionState: 'working' }),
  summaryOf(2, { title: 'Two', sessionState: 'paused' }),
  summaryOf(3, { title: 'Three', sessionState: 'asking' }),
];

const sessions = (): readonly SessionSummary[] => [
  sessionSummaryOf('loose', { title: 'Loose', cwd: '/srv/x' }),
];

function explorerOf(openCards: readonly CardSummary[], loose: readonly SessionSummary[]) {
  return (
    <SessionExplorer
      openCards={openCards}
      sessions={loose}
      projects={projects}
      activeCardId={1}
      userHome={null}
      spaceId={null}
      width={260}
      onActivate={vi.fn()}
      onOpenCard={vi.fn()}
      onCloseTab={vi.fn()}
      onHide={vi.fn()}
    />
  );
}

describe('SessionExplorer rows', () => {
  it('does not render rows again when a refresh brings equal data in new objects', () => {
    const view = render(explorerOf(cards(), sessions()));
    const first = indicator.renders;
    expect(first).toBeGreaterThan(0);
    view.rerender(explorerOf(cards(), sessions()));
    expect(indicator.renders).toBe(first);
  });

  it('renders only the row that changed', () => {
    const view = render(explorerOf(cards(), sessions()));
    const first = indicator.renders;
    const changed = cards().map((summary) =>
      summary.card.id === 2 ? { ...summary, card: { ...summary.card, title: 'Two!' } } : summary,
    );
    view.rerender(explorerOf(changed, sessions()));
    expect(indicator.renders - first).toBe(1);
  });
});
