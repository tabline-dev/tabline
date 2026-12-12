import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AccountView } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getAccount,
  requestAccountCode,
  verifyAccountCode,
  joinWaitlist,
  revokeAccountSession,
  signOutOfAccount,
} = vi.hoisted(() => ({
  getAccount: vi.fn(),
  requestAccountCode: vi.fn(),
  verifyAccountCode: vi.fn(),
  joinWaitlist: vi.fn(),
  revokeAccountSession: vi.fn(),
  signOutOfAccount: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({
  getAccount,
  requestAccountCode,
  verifyAccountCode,
  joinWaitlist,
  revokeAccountSession,
  signOutOfAccount,
}));

const { ProfileView, resendAfterMs, russianMonths, rubles, planLine } = await import(
  '../src/components/ProfileView.tsx'
);

const signedOut: AccountView = {
  signedIn: false,
  email: null,
  plan: 'free',
  proUntil: null,
  plans: [],
  payments: [],
  sessions: [],
  cloudUrl: 'https://cloud.liubimba.ru',
  cloudKey: null,
  offline: false,
  pendingEmail: null,
  viewer: 'local',
};

const codeSent: AccountView = { ...signedOut, pendingEmail: 'ann@example.com' };

const signedIn: AccountView = {
  ...signedOut,
  signedIn: true,
  email: 'ann@example.com',
  plan: 'pro',
  proUntil: '2027-03-05T12:00:00.000Z',
  cloudKey: 'ab12:cd34:ef56:7890',
  plans: [
    { id: 'pro-1m', months: 1, price: '290.00' },
    { id: 'pro-3m', months: 3, price: '790.00' },
    { id: 'pro-12m', months: 12, price: '2900.00' },
  ],
  payments: [
    {
      id: 1,
      createdAt: '2027-02-05T12:00:00.000Z',
      planId: 'pro-1m',
      months: 1,
      amount: '290.00',
      status: 'succeeded',
      receiptUrl: 'https://lknpd.nalog.ru/api/v1/receipt/7700/abc/print',
    },
  ],
  sessions: [
    {
      id: 1,
      name: 'Tabline on laptop',
      createdAt: '2027-01-10T12:00:00.000Z',
      lastSeenAt: '2027-01-10T12:00:00.000Z',
      current: true,
    },
    {
      id: 2,
      name: 'Tabline on desktop',
      createdAt: '2027-01-11T12:00:00.000Z',
      lastSeenAt: '2027-01-11T12:00:00.000Z',
      current: false,
    },
  ],
};

describe('Profile helpers', () => {
  it('say how many months in Russian', () => {
    expect([1, 2, 3, 5, 11, 12, 21, 22, 25].map(russianMonths)).toEqual([
      '1 месяц',
      '2 месяца',
      '3 месяца',
      '5 месяцев',
      '11 месяцев',
      '12 месяцев',
      '21 месяц',
      '22 месяца',
      '25 месяцев',
    ]);
  });

  it('show prices in roubles', () => {
    expect(rubles('290.00')).toBe('290 ₽');
    expect(rubles('290.50')).toBe('290,50 ₽');
  });

  it('describe the plan with its end date', () => {
    expect(planLine({ plan: 'pro', proUntil: '2027-03-05T12:00:00.000Z' })).toBe(
      'Pro until 5 March 2027',
    );
    expect(planLine({ plan: 'trial', proUntil: '2027-01-24T12:00:00.000Z' })).toBe(
      'Trial until 24 January 2027',
    );
    expect(planLine({ plan: 'free', proUntil: null })).toBe('Free');
  });
});

describe('ProfileView', () => {
  beforeEach(() => {
    for (const mock of [
      getAccount,
      requestAccountCode,
      verifyAccountCode,
      joinWaitlist,
      revokeAccountSession,
      signOutOfAccount,
    ]) {
      mock.mockReset();
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('signs in with an email and the code sent to it', async () => {
    getAccount.mockResolvedValue(signedOut);
    requestAccountCode.mockResolvedValue(codeSent);
    verifyAccountCode.mockResolvedValue(signedIn);
    render(<ProfileView />);
    await userEvent.type(await screen.findByLabelText('Email'), 'ann@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(requestAccountCode).toHaveBeenCalledWith('ann@example.com');
    expect(await screen.findByText('We sent a 6-digit code to ann@example.com.')).toBeDefined();
    const signIn = screen.getByRole('button', { name: 'Sign in' });
    await userEvent.type(screen.getByLabelText('Code'), '12a345');
    expect(signIn.hasAttribute('disabled')).toBe(true);
    await userEvent.type(screen.getByLabelText('Code'), '6');
    await userEvent.click(signIn);
    expect(verifyAccountCode).toHaveBeenCalledWith('123456');
    expect(await screen.findByText('Pro until 5 March 2027')).toBeDefined();
  });

  it('links the privacy policy and the offer before signing in', async () => {
    getAccount.mockResolvedValue(signedOut);
    render(<ProfileView />);
    const privacy = await screen.findByRole('link', { name: 'privacy policy' });
    expect(privacy.getAttribute('href')).toBe('https://cloud.liubimba.ru/privacy');
    expect(screen.getByRole('link', { name: 'public offer' }).getAttribute('href')).toBe(
      'https://cloud.liubimba.ru/offer',
    );
    expect(screen.getByText(/By signing in you agree to the/)).toBeDefined();
    expect(screen.getByText('Sign in to your Tabline account on this board.')).toBeDefined();
    expect(screen.queryByText(/Tabline Pro/)).toBeNull();
  });

  it('offers to send the code again after a minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getAccount.mockResolvedValue(signedOut);
    requestAccountCode.mockResolvedValue(codeSent);
    render(<ProfileView />);
    await userEvent.type(await screen.findByLabelText('Email'), 'ann@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await screen.findByLabelText('Code');
    expect(screen.queryByText(/Didn't get the code/)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(resendAfterMs);
    });
    expect(screen.getByText(/Didn't get the code\? Check spam or/)).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'send again' }));
    expect(requestAccountCode).toHaveBeenLastCalledWith('ann@example.com');
    expect(requestAccountCode).toHaveBeenCalledTimes(2);
  });

  it('shows why the code could not be sent', async () => {
    getAccount.mockResolvedValue(signedOut);
    requestAccountCode.mockRejectedValue(new Error('The cloud is unreachable; try again later'));
    render(<ProfileView />);
    await userEvent.type(await screen.findByLabelText('Email'), 'ann@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The cloud is unreachable; try again later',
    );
  });

  it('shows the email, the plan, payments and boards but nothing to buy when signed in', async () => {
    getAccount.mockResolvedValue(signedIn);
    render(<ProfileView />);
    expect(await screen.findByText('ann@example.com')).toBeDefined();
    expect(screen.getByText('Pro until 5 March 2027')).toBeDefined();
    expect(screen.queryByRole('button', { name: /₽/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /buy/i })).toBeNull();
    const payment = within(screen.getByRole('table')).getAllByRole('row')[1];
    if (payment === undefined) throw new Error('No payment row');
    expect(
      within(payment)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['5 February 2027', '1 месяц', '290 ₽', 'Paid', 'Receipt']);
    expect(within(payment).getByRole('link', { name: 'Receipt' }).getAttribute('href')).toBe(
      'https://lknpd.nalog.ru/api/v1/receipt/7700/abc/print',
    );
    expect(screen.getByText('This board')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Revoke Tabline on laptop' })).toBeNull();
    expect(
      screen.getByText('Cloud: https://cloud.liubimba.ru · key ab12:cd34:ef56:7890'),
    ).toBeDefined();
  });

  it('lays the account, the plan and billing, and the signed-in boards out as panels', async () => {
    getAccount.mockResolvedValue(signedIn);
    render(<ProfileView />);
    const account = await screen.findByRole('region', { name: 'Account' });
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Account', 'Plan and billing', 'Signed-in boards']);
    expect(within(account).getByText('ann@example.com').closest('.row')).not.toBeNull();
    expect(within(account).getByRole('button', { name: 'Sign out' })).toBeDefined();
    const billing = screen.getByRole('region', { name: 'Plan and billing' });
    expect(within(billing).getByText('Pro until 5 March 2027').closest('.row')).not.toBeNull();
    expect(within(billing).getByRole('table')).toBeDefined();
    expect(
      within(screen.getByRole('region', { name: 'Signed-in boards' })).getByText('This board'),
    ).toBeDefined();
  });

  it('asks to sign in inside the account panel when signed out', async () => {
    getAccount.mockResolvedValue(signedOut);
    render(<ProfileView />);
    const account = await screen.findByRole('region', { name: 'Account' });
    expect(within(account).getByLabelText('Email')).toBeDefined();
    expect(within(account).queryByLabelText('Email for Pro news')).toBeNull();
  });

  it('shows a trial and the free plan', async () => {
    getAccount.mockResolvedValue({
      ...signedIn,
      plan: 'trial',
      proUntil: '2027-01-24T12:00:00.000Z',
    });
    const { unmount } = render(<ProfileView />);
    expect(await screen.findByText('Trial until 24 January 2027')).toBeDefined();
    unmount();
    getAccount.mockResolvedValue({ ...signedIn, plan: 'free', proUntil: null, payments: [] });
    render(<ProfileView />);
    expect(await screen.findByText('Free')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Payments' })).toBeNull();
  });

  it('offers the Pro waitlist without signing in, with an empty address', async () => {
    getAccount.mockResolvedValue(signedOut);
    joinWaitlist.mockResolvedValue({ joined: true, email: 'bob@example.com', plan: 'pro' });
    render(<ProfileView />);
    const billing = await screen.findByRole('region', { name: 'Plan and billing' });
    expect(within(billing).getByText('Pro is coming')).toBeDefined();
    const email = within(billing).getByLabelText('Email for Pro news');
    expect((email as HTMLInputElement).value).toBe('');
    const notify = within(billing).getByRole('button', { name: 'Notify me' });
    expect(notify.hasAttribute('disabled')).toBe(true);
    const status = within(billing).getByRole('status');
    expect(status.textContent).toBe('');
    expect(within(billing).queryByRole('link', { name: 'Privacy policy' })).toBeNull();
    await userEvent.type(email, ' bob@example.com ');
    await userEvent.click(notify);
    expect(joinWaitlist).toHaveBeenCalledWith('bob@example.com');
    expect(await within(billing).findByText("You're on the list as bob@example.com.")).toBe(status);
    expect(document.activeElement).toBe(status);
    expect(within(billing).queryByRole('button', { name: 'Notify me' })).toBeNull();
  });

  it('fills the waitlist address with the signed-in email', async () => {
    getAccount.mockResolvedValue(signedIn);
    joinWaitlist.mockResolvedValue({ joined: true, email: 'ann@example.com', plan: 'pro' });
    render(<ProfileView />);
    const billing = await screen.findByRole('region', { name: 'Plan and billing' });
    const email = within(billing).getByLabelText('Email for Pro news');
    expect((email as HTMLInputElement).value).toBe('ann@example.com');
    const privacy = within(billing).getByRole('link', { name: 'Privacy policy' });
    expect(privacy.getAttribute('href')).toBe('https://cloud.liubimba.ru/privacy');
    expect(privacy.getAttribute('target')).toBe('_blank');
    await userEvent.click(within(billing).getByRole('button', { name: 'Notify me' }));
    expect(joinWaitlist).toHaveBeenCalledWith('ann@example.com');
    expect((await within(billing).findByRole('status')).textContent).toBe(
      "You're on the list as ann@example.com.",
    );
  });

  it('says why joining the waitlist failed and keeps the form', async () => {
    getAccount.mockResolvedValue(signedOut);
    joinWaitlist.mockRejectedValue(new Error('Too many sign-ups from this network; try later'));
    render(<ProfileView />);
    const billing = await screen.findByRole('region', { name: 'Plan and billing' });
    await userEvent.type(within(billing).getByLabelText('Email for Pro news'), 'bob@example.com');
    await userEvent.click(within(billing).getByRole('button', { name: 'Notify me' }));
    expect((await within(billing).findByRole('alert')).textContent).toBe(
      'Too many sign-ups from this network; try later',
    );
    expect(within(billing).getByRole('button', { name: 'Notify me' })).toBeDefined();
  });

  it('revokes another board and signs out', async () => {
    getAccount.mockResolvedValue(signedIn);
    revokeAccountSession.mockResolvedValue({
      ...signedIn,
      sessions: signedIn.sessions?.slice(0, 1),
    });
    signOutOfAccount.mockResolvedValue(signedOut);
    render(<ProfileView />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke Tabline on desktop' }));
    expect(revokeAccountSession).toHaveBeenCalledWith(2);
    expect(await screen.findByText('Tabline on laptop')).toBeDefined();
    expect(screen.queryByText('Tabline on desktop')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('Email')).toBeDefined();
  });

  it('says when the cloud is unreachable and shows the last known state', async () => {
    getAccount.mockResolvedValue({ ...signedIn, offline: true });
    render(<ProfileView />);
    expect(
      await screen.findByText('The cloud is unreachable; this is the last known state.'),
    ).toBeDefined();
    expect(screen.getByText('Pro until 5 March 2027')).toBeDefined();
  });

  it('shows a remote viewer the plan only', async () => {
    const remoteView: AccountView = {
      signedIn: true,
      email: signedIn.email,
      plan: signedIn.plan,
      proUntil: signedIn.proUntil,
      plans: signedIn.plans,
      cloudUrl: signedIn.cloudUrl,
      cloudKey: signedIn.cloudKey,
      offline: false,
      pendingEmail: null,
      viewer: 'remote',
    };
    getAccount.mockResolvedValue(remoteView);
    render(<ProfileView />);
    expect(await screen.findByText('Pro until 5 March 2027')).toBeDefined();
    expect(screen.getByText("Manage your account on the board's own machine.")).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('ann@example.com')).toBeNull();
    expect(screen.queryByText('Pro is coming')).toBeNull();
  });

  it('shows why the account could not be loaded', async () => {
    getAccount.mockRejectedValue(new Error('The server answered 500'));
    render(<ProfileView />);
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
  });
});
