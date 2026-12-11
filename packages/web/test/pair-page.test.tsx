import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { claimDevice } = vi.hoisted(() => ({ claimDevice: vi.fn() }));

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client.ts')>()),
  claimDevice,
}));

const { PairPage, pairingCodeOf, pairingIsRepairOf } = await import(
  '../src/components/PairPage.tsx'
);

const iPhoneSafari =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('the pair page', () => {
  beforeEach(() => {
    claimDevice.mockReset();
  });

  it('offers to pair the device under a name taken from its browser', () => {
    render(<PairPage code="abc" userAgent={iPhoneSafari} onPaired={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Pair this device' })).toBeDefined();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Device name' }).value).toBe(
      'iPhone Safari',
    );
  });

  it('claims the code under the chosen name and hands the token on', async () => {
    claimDevice.mockResolvedValue('device-token');
    const onPaired = vi.fn();
    render(<PairPage code="abc" userAgent={iPhoneSafari} onPaired={onPaired} />);
    const name = screen.getByRole('textbox', { name: 'Device name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Work phone');
    await userEvent.click(screen.getByRole('button', { name: 'Pair' }));
    expect(claimDevice).toHaveBeenCalledWith('abc', 'Work phone');
    expect(onPaired).toHaveBeenCalledWith('device-token');
  });

  it('shows why the board refused the link', async () => {
    claimDevice.mockRejectedValue(
      new Error(
        "This pairing link was already used or has expired. Ask the board's owner for a new link.",
      ),
    );
    const onPaired = vi.fn();
    render(<PairPage code="abc" userAgent="" onPaired={onPaired} />);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Device name' }).value).toBe(
      'Browser',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pair' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      "This pairing link was already used or has expired. Ask the board's owner for a new link.",
    );
    expect(onPaired).not.toHaveBeenCalled();
  });

  it('finds the code only in the fragment of the pair address', () => {
    expect(pairingCodeOf({ pathname: '/pair', hash: '#abc' })).toBe('abc');
    expect(pairingCodeOf({ pathname: '/pair', hash: '' })).toBeNull();
    expect(pairingCodeOf({ pathname: '/', hash: '#abc' })).toBeNull();
  });

  it('asks for no name when the link re-pairs a device that is already on the board', async () => {
    claimDevice.mockResolvedValue('device-token');
    const onPaired = vi.fn();
    render(<PairPage code="abc" userAgent="" repairing onPaired={onPaired} />);
    expect(screen.queryByRole('textbox', { name: 'Device name' })).toBeNull();
    const pair = screen.getByRole<HTMLButtonElement>('button', { name: 'Pair' });
    expect(pair.disabled).toBe(false);
    await userEvent.click(pair);
    expect(claimDevice).toHaveBeenCalledWith('abc', '');
    expect(onPaired).toHaveBeenCalledWith('device-token');
  });

  it('reads the re-pair flag from the query of the pair address', () => {
    expect(pairingIsRepairOf({ search: '?again=1' })).toBe(true);
    expect(pairingIsRepairOf({ search: '' })).toBe(false);
  });
});
