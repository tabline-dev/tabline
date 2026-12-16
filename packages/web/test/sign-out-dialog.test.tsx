import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  const { signOutWaitMs } = await import('../src/components/SignOutDialog.tsx');
  return { token, SignOutDialog, signOutWaitMs };
}

describe('signing a paired device out', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
    signOutThisDevice.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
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

  it('shows the progress and cannot be closed until the board answers', async () => {
    signOutThisDevice.mockReturnValue(new Promise(() => undefined));
    const onClose = vi.fn();
    const { SignOutDialog } = await freshDialog();
    render(<SignOutDialog onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const progress = screen.getByRole('button', { name: 'Signing out…' });
    expect(progress.getAttribute('aria-busy')).toBe('true');
    expect(progress.querySelector('.indicator-spinner')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens again when the browser closes it by itself before the board answers', async () => {
    signOutThisDevice.mockReturnValue(new Promise(() => undefined));
    const { SignOutDialog } = await freshDialog();
    render(<SignOutDialog onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    const showModal = vi.fn();
    dialog.showModal = showModal;
    fireEvent(dialog, new Event('close'));
    expect(showModal).toHaveBeenCalledOnce();
  });

  it('lets the person go on when the board does not answer in time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signOutThisDevice.mockReturnValue(new Promise(() => undefined));
    const onClose = vi.fn();
    const { token, SignOutDialog, signOutWaitMs } = await freshDialog();
    render(<SignOutDialog onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(signOutWaitMs);
    });
    expect(screen.getByRole('alert').textContent).toBe('The board did not answer. Try again.');
    expect(token.signInState()).toBe('signed-in');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
