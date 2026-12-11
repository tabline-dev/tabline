import { type ReactNode, useEffect, useId } from 'react';
import type { RemoteHealth, SetupStep } from '../workbench/remote-status.ts';
import type { RemoteCategory } from '../workbench/view.ts';
import { LineIcon } from './LineIcon.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export const remoteCategoryTitles: Readonly<Record<RemoteCategory, string>> = {
  access: 'Remote access',
  server: 'Your own server',
  telegram: 'Telegram',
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
      <rect x="3" y="3.5" width="10" height="7.5" rx="1.5" />
      <rect x="11" y="13" width="10" height="7.5" rx="1.5" />
      <path d="M8 11v4.5h3M16 13V8.5h-3" />
    </TabIcon>
  ),
  server: (
    <TabIcon>
      <rect x="3.5" y="4" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13" width="17" height="7" rx="1.5" />
      <path d="M7 7.5h3M7 16.5h3M15.5 7.5h1.5M15.5 16.5h1.5" />
    </TabIcon>
  ),
  telegram: (
    <TabIcon>
      <path d="M20.5 3.5 3.5 10.5l6.5 3 3 6.5Z" />
      <path d="M20.5 3.5 10 13.5" />
    </TabIcon>
  ),
};

export function useHealthReport(health: RemoteHealth, onHealth: HealthReport | undefined): void {
  const { tone, word, fact } = health;
  useEffect(() => {
    onHealth?.({ tone, word, fact });
  }, [tone, word, fact, onHealth]);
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
        <StatusIndicator tone={health.tone} label={health.word} />
      </div>
      <p className="remote-status-fact">{health.fact}</p>
    </header>
  );
}

const stepStateWords = { done: 'done', current: 'to do now', later: 'later' } as const;

function BlockIcon({ children }: { readonly children: ReactNode }) {
  return (
    <LineIcon className="remote-block-glyph" size={16}>
      {children}
    </LineIcon>
  );
}

export const remoteBlockIcons = {
  checklist: (
    <BlockIcon>
      <path d="m3.5 6.5 2 2 3.5-3.5M3.5 15.5l2 2 3.5-3.5" />
      <path d="M12 7h8.5M12 16h8.5" />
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
      <path d="M6 18.5h6" />
      <rect x="15.5" y="9" width="6" height="11" rx="1.5" />
    </BlockIcon>
  ),
  server: (
    <BlockIcon>
      <rect x="3.5" y="4" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13" width="17" height="7" rx="1.5" />
      <path d="M7 7.5h3M7 16.5h3" />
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
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </BlockIcon>
  ),
  bots: (
    <BlockIcon>
      <rect x="4.5" y="8" width="15" height="12" rx="3" />
      <path d="M12 8V4M9.5 13v1.5M14.5 13v1.5" />
    </BlockIcon>
  ),
  instructions: (
    <BlockIcon>
      <path d="M4.5 4.5h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10L5.5 20v-3.5h-1a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" />
      <path d="M8 9h8M8 12.5h5" />
    </BlockIcon>
  ),
  profile: (
    <BlockIcon>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 16c.5-1.5 1.6-2.3 3-2.3s2.5.8 3 2.3M15 10h3M15 13.5h3" />
    </BlockIcon>
  ),
} as const;

export interface RemoteBlockProps {
  readonly title: string;
  readonly icon: ReactNode;
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
}

export function RemoteBlock({ title, icon, actions, children }: RemoteBlockProps) {
  const titleId = useId();
  return (
    <section className="remote-block" aria-labelledby={titleId}>
      <header className="remote-block-head">
        <span className="remote-block-icon" aria-hidden="true">
          {icon}
        </span>
        <h3 id={titleId} className="remote-block-title">
          {title}
        </h3>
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
    <RemoteBlock title={title} icon={remoteBlockIcons.checklist}>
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
