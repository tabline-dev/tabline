import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  addProject: vi.fn(),
  createCard: vi.fn(),
  updateCard: vi.fn(),
  deleteEmptyCard: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { freshProgress, createSessionCard } = await import('../src/workbench/new-session.ts');

describe('createSessionCard', () => {
  beforeEach(() => {
    client.addProject.mockReset();
    client.createCard.mockResolvedValue({ card: { id: 7 } });
    client.updateCard.mockResolvedValue({});
  });

  it('makes an in-progress card in a known folder without adding the project again', async () => {
    const project = { id: 1, name: 'alpha', path: '/work/alpha' };
    expect(await createSessionCard('/work/alpha', 'Fix', [project], freshProgress())).toBe(7);
    expect(client.addProject).not.toHaveBeenCalled();
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 1, title: 'Fix' });
    expect(client.updateCard).toHaveBeenCalledWith(7, { status: 'in_progress' });
  });

  it('adds the project once and reuses it when the card is made again', async () => {
    client.addProject.mockResolvedValue({ id: 4, name: 'beta', path: '/work/beta' });
    const progress = freshProgress();
    await createSessionCard('/work/beta', 'One', [], progress);
    await createSessionCard('/work/beta', 'Two', [], progress);
    expect(client.addProject).toHaveBeenCalledOnce();
    expect(client.createCard).toHaveBeenLastCalledWith({ projectId: 4, title: 'Two' });
  });

  it('removes the card again when it cannot be marked in progress', async () => {
    client.updateCard.mockRejectedValue(new Error('Card #7 is gone'));
    client.deleteEmptyCard.mockResolvedValue(undefined);
    const project = { id: 1, name: 'alpha', path: '/work/alpha' };
    await expect(
      createSessionCard('/work/alpha', 'Fix', [project], freshProgress()),
    ).rejects.toThrow('Card #7 is gone');
    expect(client.deleteEmptyCard).toHaveBeenCalledWith(7);
  });
});
