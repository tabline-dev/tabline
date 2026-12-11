import type { AccountView, CloudPayment, CloudPlan, CloudSession } from '@tracker/core/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buyPro,
  getAccount,
  requestAccountCode,
  revokeAccountSession,
  signOutOfAccount,
  verifyAccountCode,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { EmptyLine, Page, Panel, Row } from './Page.tsx';

export const paymentPollMs = 10_000;
export const paymentWatchMs = 10 * 60_000;
export const resendAfterMs = 60_000;

const longDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function longDate(iso: string): string {
  return longDateFormat.format(new Date(iso));
}

export function planLine(account: Pick<AccountView, 'plan' | 'proUntil'>): string {
  if (account.plan === 'free' || account.proUntil === null) return 'Free';
  const until = longDate(account.proUntil);
  return account.plan === 'pro' ? `Pro until ${until}` : `Trial until ${until}`;
}

export function russianMonths(months: number): string {
  const lastTwo = months % 100;
  const last = months % 10;
  const word =
    last === 1 && lastTwo !== 11
      ? 'месяц'
      : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)
        ? 'месяца'
        : 'месяцев';
  return `${String(months)} ${word}`;
}

export function rubles(amount: string): string {
  const [whole = amount, cents = '00'] = amount.split('.');
  return cents === '00' ? `${whole} ₽` : `${whole},${cents} ₽`;
}

export function priceLabel(plan: CloudPlan): string {
  return `${russianMonths(plan.months)} ${rubles(plan.price)}`;
}

const statusLabels: Readonly<Record<string, string>> = {
  pending: 'Pending',
  succeeded: 'Paid',
  canceled: 'Cancelled',
  refunded: 'Refunded',
};

function SignInForm({
  account,
  onChange,
}: {
  readonly account: AccountView;
  readonly onChange: (account: AccountView) => void;
}) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSentAt, setCodeSentAt] = useState<number | null>(null);
  const [canResend, setCanResend] = useState(false);
  const action = useAction();
  const pendingEmail = account.pendingEmail;

  useEffect(() => {
    if (codeSentAt === null) return;
    const timer = window.setTimeout(() => {
      setCanResend(true);
    }, resendAfterMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [codeSentAt]);

  const sendCode = (address: string) => {
    setCanResend(false);
    action.perform(async () => {
      onChange(await requestAccountCode(address));
      setCodeSentAt(Date.now());
    });
  };

  if (pendingEmail === null) {
    return (
      <form
        className="profile-form"
        onSubmit={(event) => {
          event.preventDefault();
          sendCode(email);
        }}
      >
        <p>Sign in to use Tabline Pro on this board.</p>
        <label className="profile-field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
        </label>
        <button type="submit" disabled={action.pending || email.trim() === ''}>
          Send code
        </button>
        <p className="muted">
          {'By signing in you agree to the '}
          <a href={`${account.cloudUrl}/privacy`} target="_blank" rel="noreferrer">
            privacy policy
          </a>
          {' and the '}
          <a href={`${account.cloudUrl}/offer`} target="_blank" rel="noreferrer">
            public offer
          </a>
          .
        </p>
        {action.error !== null && <p role="alert">{action.error}</p>}
      </form>
    );
  }

  return (
    <form
      className="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        action.perform(async () => {
          onChange(await verifyAccountCode(code));
        });
      }}
    >
      <p>{`We sent a 6-digit code to ${pendingEmail}.`}</p>
      <label className="profile-field">
        <span>Code</span>
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => {
            setCode(event.target.value.replace(/\D/g, ''));
          }}
        />
      </label>
      <button type="submit" disabled={action.pending || code.length !== 6}>
        Sign in
      </button>
      {canResend && (
        <p className="muted">
          {"Didn't get the code? Check spam or "}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              sendCode(pendingEmail);
            }}
          >
            send again
          </button>
        </p>
      )}
      {action.error !== null && <p role="alert">{action.error}</p>}
    </form>
  );
}

function PaymentHistory({ payments }: { readonly payments: readonly CloudPayment[] }) {
  if (payments.length === 0) return <EmptyLine>No payments yet.</EmptyLine>;
  return (
    <table className="profile-payments">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Plan</th>
          <th scope="col">Amount</th>
          <th scope="col">Status</th>
          <th scope="col">Receipt</th>
        </tr>
      </thead>
      <tbody>
        {payments.map((payment) => (
          <tr key={payment.id}>
            <td>{longDate(payment.createdAt)}</td>
            <td>{russianMonths(payment.months)}</td>
            <td>{rubles(payment.amount)}</td>
            <td>{statusLabels[payment.status] ?? payment.status}</td>
            <td>
              {payment.receiptUrl === null ? (
                <span className="muted">None</span>
              ) : (
                <a href={payment.receiptUrl} target="_blank" rel="noreferrer">
                  Receipt
                </a>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SignedInBoards({
  sessions,
  onChange,
}: {
  readonly sessions: readonly CloudSession[];
  readonly onChange: (account: AccountView) => void;
}) {
  const action = useAction();
  return (
    <>
      <ul className="settings-device-list">
        {sessions.map((session) => (
          <li key={session.id} className="settings-device">
            <span className="settings-device-name">{session.name}</span>
            <span className="muted">{`Signed in ${longDate(session.createdAt)}`}</span>
            {session.current ? (
              <span className="muted">This board</span>
            ) : (
              <button
                type="button"
                disabled={action.pending}
                aria-label={`Revoke ${session.name}`}
                onClick={() => {
                  action.perform(async () => {
                    onChange(await revokeAccountSession(session.id));
                  });
                }}
              >
                Revoke
              </button>
            )}
          </li>
        ))}
      </ul>
      {action.error !== null && <p role="alert">{action.error}</p>}
    </>
  );
}

function usePaymentWatch(onChange: (account: AccountView) => void) {
  const [watching, setWatching] = useState<{
    readonly since: number;
    readonly from: string | null;
  } | null>(null);
  const [paidUntil, setPaidUntil] = useState<string | null>(null);
  const polling = useRef(false);
  useEffect(() => {
    if (watching === null) return;
    const timer = window.setInterval(() => {
      if (Date.now() - watching.since > paymentWatchMs) {
        setWatching(null);
        return;
      }
      if (polling.current) return;
      polling.current = true;
      getAccount(true)
        .then(
          (account) => {
            onChange(account);
            if (account.proUntil !== watching.from && account.proUntil !== null) {
              setPaidUntil(account.proUntil);
              setWatching(null);
            }
          },
          () => undefined,
        )
        .finally(() => {
          polling.current = false;
        });
    }, paymentPollMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [watching, onChange]);
  const watch = useCallback((from: string | null) => {
    setPaidUntil(null);
    setWatching({ since: Date.now(), from });
  }, []);
  return { watching: watching !== null, paidUntil, watch };
}

function BuyPro({
  account,
  onChange,
}: {
  readonly account: AccountView;
  readonly onChange: (account: AccountView) => void;
}) {
  const action = useAction();
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const { watching, paidUntil, watch } = usePaymentWatch(onChange);
  const buy = (planId: string) => {
    const tab = window.open('', '_blank');
    setFallbackUrl(null);
    action.perform(async () => {
      try {
        const { confirmationUrl } = await buyPro(planId);
        if (tab === null) {
          setFallbackUrl(confirmationUrl);
        } else {
          tab.opener = null;
          tab.location.href = confirmationUrl;
        }
        watch(account.proUntil);
      } catch (error) {
        tab?.close();
        throw error;
      }
    });
  };
  return (
    <div className="profile-buy">
      <div className="profile-buy-buttons">
        {account.plans.map((plan) => (
          <button
            key={plan.id}
            type="button"
            disabled={action.pending}
            onClick={() => {
              buy(plan.id);
            }}
          >
            {priceLabel(plan)}
          </button>
        ))}
      </div>
      <p className="profile-legal muted">
        <a href={`${account.cloudUrl}/offer`} target="_blank" rel="noreferrer">
          Public offer
        </a>
        {' · '}
        <a href={`${account.cloudUrl}/privacy`} target="_blank" rel="noreferrer">
          Privacy policy
        </a>
      </p>
      {fallbackUrl !== null && (
        <p>
          <a href={fallbackUrl} target="_blank" rel="noreferrer">
            Open the payment page
          </a>
        </p>
      )}
      <p role="status" className="muted">
        {watching
          ? 'Waiting for the payment. This page updates by itself.'
          : paidUntil === null
            ? ''
            : `Payment received. Pro until ${longDate(paidUntil)}.`}
      </p>
      {action.error !== null && <p role="alert">{action.error}</p>}
    </div>
  );
}

function SignedIn({
  account,
  onChange,
}: {
  readonly account: AccountView;
  readonly onChange: (account: AccountView) => void;
}) {
  const signOut = useAction();
  return (
    <>
      <Panel id="profile-account" title="Account">
        <Row label={<span className="profile-email">{account.email ?? 'Signed in'}</span>}>
          <button
            type="button"
            disabled={signOut.pending}
            onClick={() => {
              signOut.perform(async () => {
                onChange(await signOutOfAccount());
              });
            }}
          >
            Sign out
          </button>
        </Row>
        {signOut.error !== null && <p role="alert">{signOut.error}</p>}
      </Panel>
      <Panel id="profile-billing" title="Plan and billing">
        <Row label="Plan">
          <span className="profile-plan">{planLine(account)}</span>
        </Row>
        <BuyPro account={account} onChange={onChange} />
        <h3 className="panel-subheading">Payments</h3>
        <PaymentHistory payments={account.payments ?? []} />
      </Panel>
      <Panel id="profile-boards" title="Signed-in boards">
        <SignedInBoards sessions={account.sessions ?? []} onChange={onChange} />
      </Panel>
    </>
  );
}

function CloudNote({ account }: { readonly account: AccountView }) {
  return (
    <p className="muted profile-cloud">
      {`Cloud: ${account.cloudUrl}`}
      {account.cloudKey === null ? '' : ` · key ${account.cloudKey}`}
    </p>
  );
}

export function ProfileView() {
  const [account, setAccount] = useState<AccountView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const mounted = useRef(true);
  const change = useCallback((next: AccountView) => {
    if (mounted.current) setAccount(next);
  }, []);
  useEffect(() => {
    mounted.current = true;
    getAccount().then(change, (error: unknown) => {
      if (mounted.current) setLoadError(messageOf(error));
    });
    return () => {
      mounted.current = false;
    };
  }, [change]);

  return (
    <div className="raised-frame">
      <div className="raised-panel">
        <Page
          title="Profile"
          subtitle={
            account?.offline === true
              ? 'The cloud is unreachable; this is the last known state.'
              : null
          }
          className="profile"
        >
          {account === null ? (
            <p
              className={loadError === null ? 'muted' : undefined}
              role={loadError === null ? undefined : 'alert'}
            >
              {loadError ?? 'Loading…'}
            </p>
          ) : (
            <>
              {account.viewer === 'remote' ? (
                <Panel id="profile-account" title="Account">
                  <Row label="Plan" hint="Manage your account on the board's own machine.">
                    <span className="profile-plan">
                      {account.signedIn ? planLine(account) : 'Not signed in'}
                    </span>
                  </Row>
                </Panel>
              ) : account.signedIn ? (
                <SignedIn account={account} onChange={change} />
              ) : (
                <Panel id="profile-account" title="Account">
                  <SignInForm account={account} onChange={change} />
                </Panel>
              )}
              <CloudNote account={account} />
            </>
          )}
        </Page>
      </div>
    </div>
  );
}
