import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signOutThisDevice } = vi.hoisted(() => ({ signOutThisDevice: vi.fn() }));

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client.ts')>()),
  signOutThisDevice,
}));

async function freshDialog() {
  vi.resetModules();
  const token = await import('../src/api/token.ts');
  const { SignOutDialog } = await import('../src/components/SignOutDialog.tsx');
  token.adoptToken('device-token');
  return { token, SignOutDialog };
}

describe('signing a paired device out', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
    signOutThisDevice.mockReset();
  });

  it('asks first, then signs the device out on the board and forgets its token', async () => {
    signOutThisDevice.mockResolvedValue(undefined);
    const { token, SignOutDialog } = await freshDialog();
    render(<SignOutDialog onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Sign out of this board?' });
    expect(dialog.textContent).toContain("ask the board's owner for a new link");
    expect(signOutThisDevice).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOutThisDevice).toHaveBeenCalledOnce();
    expect(token.signInState()).toBe('unpaired');
    expect(window.localStorage.getItem(token.storageKey)).toBeNull();
  });

  it('keeps the device signed in when cancelled', async () => {
    const onClose = vi.fn();
    const { token, SignOutDialog } = await freshDialog();
    render(<SignOutDialog onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(signOutThisDevice).not.toHaveBeenCalled();
    expect(token.signInState()).toBe('signed-in');
  });

  it('shows why the board refused and keeps the token', async () => {
    signOutThisDevice.mockRejectedValue(new Error('The board is offline'));
    const { token, SignOutDialog } = await freshDialog();
    render(<SignOutDialog onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The board is offline');
    expect(token.signInState()).toBe('signed-in');
  });
});
