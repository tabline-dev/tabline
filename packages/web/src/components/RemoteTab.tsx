import { type ReactNode, useEffect } from 'react';
import type { RemoteHealth, SetupStep } from '../workbench/remote-status.ts';
import type { RemoteCategory } from '../workbench/view.ts';

export const remoteCategoryTitles: Readonly<Record<RemoteCategory, string>> = {
  access: 'Remote access',
  server: 'Your own server',
  telegram: 'Telegram',
};

export const remoteCategoryDescriptions: Readonly<Record<RemoteCategory, string>> = {
  access: 'Open this board from your phone through a relay.',
  server: 'Run the relay on a server you own.',
  telegram: 'Give every session its own Telegram bot.',
};

export type HealthReport = (health: RemoteHealth) => void;

function TabIcon({ children }: { readonly children: ReactNode }) {
  return (
    <svg
      className="remote-status-icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const remoteCategoryIcons: Readonly<Record<RemoteCategory, ReactNode>> = {
  access: (
    <TabIcon>
      <rect x="8" y="9" width="8" height="12.5" rx="1.5" />
      <path d="M11 18.5h2" />
      <path d="M9 5.5a4.5 4.5 0 0 1 6 0" />
      <path d="M6.5 3a8 8 0 0 1 11 0" />
    </TabIcon>
  ),
  server: (
    <TabIcon>
      <rect x="3.5" y="4" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13" width="17" height="7" rx="1.5" />
      <path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" />
    </TabIcon>
  ),
  telegram: (
    <TabIcon>
      <path d="M21 4 3 11l6 2.5M21 4l-3 16-9-6.5M21 4 9 13.5v5.5l3-3.5" />
    </TabIcon>
  ),
};

export function useHealthReport(health: RemoteHealth, onHealth: HealthReport | undefined): void {
  const { tone, word, fact } = health;
  useEffect(() => {
    onHealth?.({ tone, word, fact });
  }, [tone, word, fact, onHealth]);
}

export function StatusPill({ health }: { readonly health: RemoteHealth }) {
  return (
    <span className="remote-pill" data-tone={health.tone}>
      <span className="remote-pill-dot" aria-hidden="true" />
      {health.word}
    </span>
  );
}

export function RemoteTabHeader({
  category,
  health,
}: {
  readonly category: RemoteCategory;
  readonly health: RemoteHealth;
}) {
  return (
    <header className="remote-status" data-tone={health.tone}>
      <div className="remote-status-heading">
        {remoteCategoryIcons[category]}
        <h2 className="remote-status-title">{remoteCategoryTitles[category]}</h2>
        <StatusPill health={health} />
      </div>
      <p className="remote-status-what">{remoteCategoryDescriptions[category]}</p>
      <p className="remote-status-fact">{health.fact}</p>
    </header>
  );
}

const stepStateWords = { done: 'done', current: 'to do now', later: 'later' } as const;

export function SetupChecklist<Id extends string>({
  steps,
  labels,
  detailOf,
  title = 'To get it working',
}: {
  readonly steps: readonly SetupStep<Id>[];
  readonly title?: string;
  readonly labels: Readonly<Record<Id, string>>;
  readonly detailOf: (step: SetupStep<Id>) => ReactNode;
}) {
  return (
    <section className="remote-setup" aria-label={title}>
      <h3 className="remote-block-title">{title}</h3>
      <ol className="remote-steps">
        {steps.map((step, index) => {
          const detail = detailOf(step);
          return (
            <li
              key={step.id}
              className="remote-step"
              data-state={step.state}
              aria-current={step.state === 'current' ? 'step' : undefined}
            >
              <span className="remote-step-mark" aria-hidden="true">
                {step.state === 'done' ? '✓' : String(index + 1)}
              </span>
              <div className="remote-step-body">
                <p className="remote-step-label">
                  {labels[step.id]}
                  <span className="visually-hidden">{`, ${stepStateWords[step.state]}`}</span>
                </p>
                {detail !== null && detail !== undefined && detail !== false && (
                  <div className="remote-step-detail">{detail}</div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function ManageBlock({
  title = 'Manage',
  action,
  children,
}: {
  readonly title?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="remote-manage" aria-label={title}>
      <div className="remote-block-head">
        <h3 className="remote-block-title">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
