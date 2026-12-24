import type { Viewer, WaitlistPlan } from '@tracker/core/types';
import { useEffect, useRef, useState } from 'react';
import { getCloudUrl, joinWaitlist } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { ProductMark } from './ProductLogo.tsx';

interface WaitlistCopy {
  readonly plan: WaitlistPlan;
  readonly inputLabel: string;
  readonly placeholder: string;
  readonly submitLabel: string;
}

interface PlanCard {
  readonly name: string;
  readonly badge: string;
  readonly amount: string;
  readonly term: string;
  readonly note: string;
  readonly features: readonly string[];
  readonly waitlist: WaitlistCopy | null;
}

const planCards: readonly PlanCard[] = [
  {
    name: 'Free',
    badge: 'Current plan',
    amount: '$0',
    term: 'forever',
    note: 'Everything that runs on your machine.',
    features: [
      'Board, cards, plans, notes, files',
      'Unlimited sessions in tmux',
      'Terminals and voice input',
      'Mobile layout and QR pairing',
      'Your own relay and Telegram bots',
      'Pause at the usage limit',
    ],
    waitlist: null,
  },
  {
    name: 'Pro',
    badge: 'Planned',
    amount: 'Price at launch',
    term: '1, 3 or 12 months',
    note: 'We run the servers for you.',
    features: [
      'Hosted relay, no server of your own',
      'Push notifications to your phone',
      'Cloud backup and sync',
      'Several machines, one account',
      'Hosted Telegram bot',
    ],
    waitlist: {
      plan: 'pro',
      inputLabel: 'Email for Pro news',
      placeholder: 'you@example.com',
      submitLabel: 'Notify me',
    },
  },
  {
    name: 'Team',
    badge: 'Coming soon',
    amount: 'Per seat',
    term: 'price later',
    note: 'For teams that share the work.',
    features: [
      'Shared boards and cards',
      'Roles',
      'Log of agent actions',
      'Launch policies',
      'SSO',
    ],
    waitlist: {
      plan: 'team',
      inputLabel: 'Work email for Team news',
      placeholder: 'you@company.com',
      submitLabel: 'I want Team',
    },
  },
];

const freePromise =
  'Features in Free will never become paid. If our hosting ever shuts down, you can run every hosted part yourself.';

function WaitlistForm({
  copy,
  planName,
  consentUrl,
}: {
  readonly copy: WaitlistCopy;
  readonly planName: string;
  readonly consentUrl: string | null;
}) {
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [joinedAs, setJoinedAs] = useState<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const action = useAction();
  useEffect(() => {
    if (joinedAs !== null) status.current?.focus();
  }, [joinedAs]);
  return (
    <form
      className="plan-card-signup"
      onSubmit={(event) => {
        event.preventDefault();
        action.perform(async () => {
          setJoinedAs((await joinWaitlist(email.trim(), copy.plan, agreed)).email);
        });
      }}
    >
      {joinedAs === null && (
        <>
          <input
            type="email"
            autoComplete="email"
            aria-label={copy.inputLabel}
            placeholder={copy.placeholder}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
          <button type="submit" disabled={action.pending || email.trim() === '' || !agreed}>
            {copy.submitLabel}
          </button>
          <div className="plan-card-agree">
            <label>
              <input
                type="checkbox"
                checked={agreed}
                onChange={(event) => {
                  setAgreed(event.target.checked);
                }}
              />
              <span>{`I agree that my email address is processed to tell me about ${planName}.`}</span>
            </label>
            {consentUrl !== null && (
              <a href={consentUrl} target="_blank" rel="noreferrer">
                Consent text
              </a>
            )}
          </div>
        </>
      )}
      <p ref={status} role="status" tabIndex={-1} className="plan-card-reply">
        {joinedAs === null ? '' : `You're on the list as ${joinedAs}.`}
      </p>
      <p role="alert" className="plan-card-reply plan-card-reply-error">
        {action.error ?? ''}
      </p>
    </form>
  );
}

function PlanCardView({
  card,
  viewer,
  consentUrl,
}: {
  readonly card: PlanCard;
  readonly consentUrl: string | null;
  readonly viewer: Viewer | null;
}) {
  return (
    <article
      className={card.waitlist === null ? 'plan-card plan-card-current' : 'plan-card'}
      aria-label={`${card.name}, ${card.badge.toLowerCase()}`}
    >
      <h2 className="plan-card-name">
        {card.name} <span className="plan-card-badge">{card.badge}</span>
      </h2>
      <p className="plan-card-price">
        <b className="plan-card-amount">{card.amount}</b>
        <span className="plan-card-term">{card.term}</span>
      </p>
      <p className="plan-card-note">{card.note}</p>
      <ul className="plan-card-features">
        {card.features.map((feature) => (
          <li key={feature} className="plan-card-feature">
            {feature}
          </li>
        ))}
      </ul>
      {card.waitlist !== null && viewer === 'local' && (
        <WaitlistForm copy={card.waitlist} planName={card.name} consentUrl={consentUrl} />
      )}
      {card.waitlist !== null && viewer === 'remote' && (
        <p className="plan-card-hint">Join the waitlist on the board's own machine.</p>
      )}
    </article>
  );
}

const tablineCloudUrl = 'https://cloud.tabline.tech';
const tablineConsentUrl = 'https://tabline.tech/consent';

function consentUrlOf(cloudUrl: string): string {
  return cloudUrl === tablineCloudUrl ? tablineConsentUrl : `${cloudUrl}/privacy`;
}

function useWaitlistCloudUrl(viewer: Viewer | null): string | null {
  const [cloudUrl, setCloudUrl] = useState<string | null>(null);
  useEffect(() => {
    if (viewer !== 'local') return;
    let mounted = true;
    getCloudUrl().then(
      (url) => {
        if (mounted) setCloudUrl(url);
      },
      () => undefined,
    );
    return () => {
      mounted = false;
    };
  }, [viewer]);
  return viewer === 'local' ? cloudUrl : null;
}

function FreeHero() {
  return (
    <header className="plans-hero">
      <ProductMark className="plans-hero-mark" size={72} />
      <h1 className="plans-hero-title">Tabline is free</h1>
      <p className="plans-hero-line">
        There is nothing to buy yet. Every feature works without an account.
      </p>
    </header>
  );
}

export function ProfileView({ viewer }: { readonly viewer: Viewer | null }) {
  const cloudUrl = useWaitlistCloudUrl(viewer);
  return (
    <div className="raised-frame">
      <div className="raised-panel">
        <div className="page plans">
          <FreeHero />
          <section className="plans-next" aria-labelledby="plans-next-heading">
            <h2 id="plans-next-heading" className="plans-next-title">
              What's next
            </h2>
            <p className="plans-next-subtitle">Free for you. Pay for our servers.</p>
            <div className="plan-cards">
              {planCards.map((card) => (
                <PlanCardView
                  key={card.name}
                  card={card}
                  viewer={viewer}
                  consentUrl={cloudUrl === null ? null : consentUrlOf(cloudUrl)}
                />
              ))}
            </div>
            <p className="plans-promise">{freePromise}</p>
            {cloudUrl !== null && (
              <p className="plans-privacy">
                <a href={`${cloudUrl}/privacy`} target="_blank" rel="noreferrer">
                  Privacy policy
                </a>
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
