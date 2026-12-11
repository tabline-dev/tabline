import { type ReactNode, useId } from 'react';

export interface SessionSettingsSectionProps {
  readonly title: string;
  readonly titleId?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

export function SessionSettingsSection({
  title,
  titleId,
  className,
  children,
}: SessionSettingsSectionProps) {
  const ownTitleId = useId();
  const headingId = titleId ?? ownTitleId;
  return (
    <section
      className={`session-settings-section${className === undefined ? '' : ` ${className}`}`}
      aria-labelledby={headingId}
    >
      <h3 className="session-settings-section-title" id={headingId}>
        {title}
      </h3>
      {children}
    </section>
  );
}

export interface SessionRowProps {
  readonly label: ReactNode;
  readonly labelId?: string;
  readonly hint?: ReactNode;
  readonly children?: ReactNode;
}

export function SessionRow({ label, labelId, hint, children }: SessionRowProps) {
  return (
    <div className="session-row">
      <span className="session-row-text">
        <span className="session-row-label" id={labelId}>
          {label}
        </span>
        {hint !== undefined && <span className="session-row-hint">{hint}</span>}
      </span>
      {children}
    </div>
  );
}
