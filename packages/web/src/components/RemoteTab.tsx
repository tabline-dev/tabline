import { type ReactNode, useEffect, useId } from 'react';
import type { RemoteHealth, SetupStep } from '../workbench/remote-status.ts';
import type { RemoteCategory } from '../workbench/view.ts';
import { LineIcon } from './LineIcon.tsx';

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
    <LineIcon className="category-icon" size={18}>
      {children}
    </LineIcon>
  );
}

export const remoteCategoryIcons: Readonly<Record<RemoteCategory, ReactNode>> = {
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
    <header className="category-page-head remote-status" data-tone={health.tone}>
      <div className="remote-status-heading">
        <h2 className="category-page-title">{remoteCategoryTitles[category]}</h2>
        <StatusPill health={health} />
      </div>
      <p className="category-page-description remote-status-what">
        {remoteCategoryDescriptions[category]}
      </p>
      <p className="remote-status-fact">{health.fact}</p>
    </header>
  );
}

const stepStateWords = { done: 'done', current: 'to do now', later: 'later' } as const;

function BlockIcon({ children }: { readonly children: ReactNode }) {
  return (
    <LineIcon className="remote-block-glyph" size={20}>
      {children}
    </LineIcon>
  );
}

export const remoteBlockIcons = {
  checklist: (
    <BlockIcon>
      <path d="m4 6.5 1.5 1.5 3-3M4 13.5l1.5 1.5 3-3" />
      <path d="M11.5 7h8.5M11.5 14h8.5M11.5 19.5h5.5" />
      <circle cx="6" cy="19.5" r="1.5" />
    </BlockIcon>
  ),
  connection: (
    <BlockIcon>
      <path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7l-1.1 1.1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.1-1.1" />
    </BlockIcon>
  ),
  devices: (
    <BlockIcon>
      <rect x="2.5" y="4.5" width="13" height="10" rx="1.5" />
      <path d="M5.5 18h7" />
      <rect x="15.5" y="8.5" width="6" height="11" rx="1.5" />
      <path d="M18 17h1" />
    </BlockIcon>
  ),
  server: (
    <BlockIcon>
      <rect x="3.5" y="4" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13" width="17" height="7" rx="1.5" />
      <path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" />
    </BlockIcon>
  ),
  relay: (
    <BlockIcon>
      <circle cx="12" cy="12" r="2" />
      <path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8" />
      <path d="M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6" />
    </BlockIcon>
  ),
  account: (
    <BlockIcon>
      <circle cx="12" cy="9" r="3.5" />
      <path d="M5.5 19.5c.8-3.3 3.3-5 6.5-5s5.7 1.7 6.5 5" />
    </BlockIcon>
  ),
  bots: (
    <BlockIcon>
      <rect x="4.5" y="8" width="15" height="11.5" rx="3" />
      <path d="M12 8V4.5M10.5 4.5h3" />
      <path d="M9 13h.01M15 13h.01M10 16.5h4" />
    </BlockIcon>
  ),
  instructions: (
    <BlockIcon>
      <path d="M4.5 5.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h-1a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </BlockIcon>
  ),
  profile: (
    <BlockIcon>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 16c.5-1.5 1.6-2.3 3-2.3s2.5.8 3 2.3M14.5 10h3M14.5 13h3" />
    </BlockIcon>
  ),
} as const;

export interface RemoteBlockProps {
  readonly title: string;
  readonly description: string;
  readonly icon: ReactNode;
  readonly actions?: ReactNode;
  readonly spansRow?: boolean;
  readonly children?: ReactNode;
}

export function RemoteBlock({
  title,
  description,
  icon,
  actions,
  spansRow = false,
  children,
}: RemoteBlockProps) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <section
      className={spansRow ? 'remote-block remote-block-row' : 'remote-block'}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <header className="remote-block-head">
        <span className="remote-block-icon" aria-hidden="true">
          {icon}
        </span>
        <div className="remote-block-text">
          <h3 id={titleId} className="remote-block-title">
            {title}
          </h3>
          <p id={descriptionId} className="remote-block-description">
            {description}
          </p>
        </div>
        {actions !== undefined && actions !== null && actions !== false && (
          <div className="remote-block-actions">{actions}</div>
        )}
      </header>
      {children !== undefined && <div className="remote-block-body">{children}</div>}
    </section>
  );
}

export function RemoteBlocks({ children }: { readonly children: ReactNode }) {
  return <div className="remote-blocks">{children}</div>;
}

const setupDescription = 'What is left before it works. Do the highlighted step now.';

export function SetupChecklist<Id extends string>({
  steps,
  labels,
  detailOf,
  title = 'To get it working',
  description = setupDescription,
}: {
  readonly steps: readonly SetupStep<Id>[];
  readonly title?: string;
  readonly description?: string;
  readonly labels: Readonly<Record<Id, string>>;
  readonly detailOf: (step: SetupStep<Id>) => ReactNode;
}) {
  return (
    <RemoteBlock title={title} description={description} icon={remoteBlockIcons.checklist} spansRow>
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
    </RemoteBlock>
  );
}
