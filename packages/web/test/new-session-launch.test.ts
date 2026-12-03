import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  addProject: vi.fn(),
  createCard: vi.fn(),
  startSession: vi.fn(),
  updateCard: vi.fn(),
  deleteEmptyCard: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { freshProgress, startNamedSession } = await import('../src/workbench/new-session.ts');
const { forgetCardLaunch, pendingLaunchOf } = await import('../src/workbench/pending-launches.ts');

describe('startNamedSession', () => {
  beforeEach(() => {
    forgetCardLaunch(7);
    client.createCard.mockResolvedValue({ card: { id: 7 } });
    client.updateCard.mockResolvedValue({});
    client.startSession.mockResolvedValue({ target: 'trk-0000beef', sessionId: null });
  });

  it('remembers the launch so the card pane shows it instead of offering Start', async () => {
    const project = { id: 1, name: 'alpha', path: '/work/alpha' };
    expect(await startNamedSession('/work/alpha', 'Fix', [project], freshProgress())).toBe(7);
    expect(pendingLaunchOf(7)).toBe('trk-0000beef');
  });
});
