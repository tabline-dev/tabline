import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { listProjects } = vi.hoisted(() => ({ listProjects: vi.fn() }));

const { changeListeners } = vi.hoisted(() => ({ changeListeners: new Set<() => void>() }));

vi.mock('../src/api/events.ts', () => ({
  onChange: (listener: () => void) => {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },
}));
vi.mock('../src/api/token.ts', () => ({
  hasToken: () => true,
  subscribeToken: () => () => undefined,
}));
vi.mock('../src/api/client.ts', () => ({
  listProjects,
  listCards: () => Promise.resolve([]),
  addProject: vi.fn(),
  createCard: vi.fn(),
}));

const { App } = await import('../src/App.tsx');

describe('App header', () => {
  it('shows the failure when the projects cannot be loaded', async () => {
    listProjects.mockRejectedValue(new Error('The server answered 500'));
    render(<App />);
    const alerts = await screen.findAllByText('The server answered 500');
    expect(alerts.length).toBeGreaterThan(0);
    expect(screen.queryByText(/Add a project or start/)).toBeNull();
  });

  it('shows the hint to add a project once the load succeeded with none', async () => {
    listProjects.mockResolvedValue([]);
    render(<App />);
    expect(await screen.findByText(/Add a project or start/)).toBeDefined();
  });

  it('keeps the new card form when a later refresh of the projects fails', async () => {
    listProjects.mockResolvedValue([{ id: 1, name: 'alpha', path: '/a' }]);
    render(<App />);
    expect(await screen.findByRole('textbox', { name: 'New card title' })).toBeDefined();
    listProjects.mockRejectedValue(new Error('The server answered 500'));
    act(() => {
      for (const listener of changeListeners) listener();
    });
    expect((await screen.findAllByText('The server answered 500')).length).toBeGreaterThan(0);
    expect(screen.getByRole('textbox', { name: 'New card title' })).toBeDefined();
  });
});
