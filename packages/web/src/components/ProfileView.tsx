import type { AccountView, CloudPayment, CloudSession } from '@tracker/core/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAccount,
  joinWaitlist,
  requestAccountCode,
  revokeAccountSession,
  signOutOfAccount,
  verifyAccountCode,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import { Page, Panel, Row } from './Page.tsx';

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
        <p>Sign in to your Tabline account on this board.</p>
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
  if (payments.length === 0) return null;
  return (
    <>
      <h3 className="panel-subheading">Payments</h3>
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
    </>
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

function ProWaitlist({
  prefilledEmail,
  privacyUrl,
}: {
  readonly prefilledEmail: string;
  readonly privacyUrl: string | null;
}) {
  const [email, setEmail] = useState(prefilledEmail);
  const [joinedAs, setJoinedAs] = useState<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const action = useAction();
  useEffect(() => {
    if (joinedAs !== null) status.current?.focus();
  }, [joinedAs]);
  return (
    <>
      <Row
        label="Pro is coming"
        hint={
          <>
            A hosted relay, push notifications and cloud sync. Leave an email and we will write when
            Pro opens.
            {privacyUrl !== null && (
              <>
                {' '}
                <a href={privacyUrl} target="_blank" rel="noreferrer">
                  Privacy policy
                </a>
              </>
            )}
          </>
        }
      >
        {joinedAs === null && (
          <form
            className="profile-waitlist"
            onSubmit={(event) => {
              event.preventDefault();
              action.perform(async () => {
                setJoinedAs((await joinWaitlist(email.trim())).email);
              });
            }}
          >
            <input
              type="email"
              autoComplete="email"
              aria-label="Email for Pro news"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
            />
            <button type="submit" disabled={action.pending || email.trim() === ''}>
              Notify me
            </button>
          </form>
        )}
        <p ref={status} role="status" tabIndex={-1} className="profile-waitlist-status">
          {joinedAs === null ? '' : `You're on the list as ${joinedAs}.`}
        </p>
      </Row>
      {action.error !== null && <p role="alert">{action.error}</p>}
    </>
  );
}

function PlanAndBilling({ account }: { readonly account: AccountView }) {
  return (
    <Panel id="profile-billing" title="Plan and billing">
      <Row label="Plan">
        <span className="profile-plan">{planLine(account)}</span>
      </Row>
      <ProWaitlist
        prefilledEmail={account.signedIn ? (account.email ?? '') : ''}
        privacyUrl={account.signedIn ? `${account.cloudUrl}/privacy` : null}
      />
      <PaymentHistory payments={account.payments ?? []} />
    </Panel>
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
      <PlanAndBilling account={account} />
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
                <>
                  <Panel id="profile-account" title="Account">
                    <SignInForm account={account} onChange={change} />
                  </Panel>
                  <PlanAndBilling account={account} />
                </>
              )}
              <CloudNote account={account} />
            </>
          )}
        </Page>
      </div>
    </div>
  );
}
