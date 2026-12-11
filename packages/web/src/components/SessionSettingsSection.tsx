import type { ReactNode } from 'react';

export interface SessionSettingsSectionProps {
  readonly title: string;
  readonly titleId?: string;
  readonly children: ReactNode;
}

export function SessionSettingsSection({ title, titleId, children }: SessionSettingsSectionProps) {
  return (
    <section className="session-settings-section" aria-label={title}>
      <h3 className="session-settings-section-title" id={titleId}>
        {title}
      </h3>
      {children}
    </section>
  );
}

export interface SessionRowProps {
  readonly label: ReactNode;
  readonly hint?: ReactNode;
  readonly children?: ReactNode;
}

export function SessionRow({ label, hint, children }: SessionRowProps) {
  return (
    <div className="session-row">
      <span className="session-row-text">
        <span className="session-row-label">{label}</span>
        {hint !== undefined && <span className="session-row-hint">{hint}</span>}
      </span>
      {children}
    </div>
  );
}
