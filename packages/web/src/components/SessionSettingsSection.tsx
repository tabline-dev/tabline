import { type ReactNode, useId } from 'react';
import { IconLabel } from './IconLabel.tsx';

export interface SessionSettingsSectionProps {
  readonly title: string;
  readonly icon: ReactNode;
  readonly titleId?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

export function SessionSettingsSection({
  title,
  icon,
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
        <IconLabel icon={icon} />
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
  readonly wide?: boolean;
  readonly children?: ReactNode;
}

export function SessionRow({ label, labelId, hint, wide = false, children }: SessionRowProps) {
  return (
    <div className={wide ? 'session-row session-row-wide' : 'session-row'}>
      <span className="session-row-text">
        <span className="session-row-label" id={labelId}>
          {label}
        </span>
        {hint !== undefined && <span className="session-row-hint visually-hidden">{hint}</span>}
      </span>
      {children}
    </div>
  );
}
