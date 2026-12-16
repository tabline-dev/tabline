import { type ReactNode, useEffect, useId } from 'react';
import type { RemoteHealth, SetupStep } from '../workbench/remote-status.ts';
import type { RemoteCategory } from '../workbench/view.ts';
import { LineIcon } from './LineIcon.tsx';
import { type PageBlockName, useBlockHidden } from './PageBlocks.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

export const remoteCategoryTitles: Readonly<Record<RemoteCategory, string>> = {
  access: 'Remote access',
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

export interface RemoteBlockProps {
  readonly title: string;
  readonly block?: PageBlockName;
  readonly accented?: boolean;
  readonly children?: ReactNode;
}

export function RemoteBlock({ title, block, accented = false, children }: RemoteBlockProps) {
  const titleId = useId();
  return (
    <section
      className={accented ? 'remote-block remote-block-accented' : 'remote-block'}
      aria-labelledby={titleId}
      hidden={useBlockHidden(block)}
    >
      <header className="remote-block-head">
        <h3 id={titleId} className="remote-block-title">
          {title}
        </h3>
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
  block,
  children,
}: {
  readonly steps: readonly SetupStep<Id>[];
  readonly title?: string;
  readonly labels: Readonly<Record<Id, string>>;
  readonly detailOf: (step: SetupStep<Id>) => ReactNode;
  readonly block: PageBlockName;
  readonly children?: ReactNode;
}) {
  return (
    <RemoteBlock title={title} block={block}>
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
      {children}
    </RemoteBlock>
  );
}
