import type { ReactNode } from 'react';

export type PageWidth = 'readable' | 'full';

export interface PageProps {
  readonly title: string;
  readonly subtitle?: ReactNode;
  readonly className?: string;
  readonly width?: PageWidth;
  readonly children: ReactNode;
}

export function Page({ title, subtitle, className, width = 'readable', children }: PageProps) {
  const classes = ['page', width === 'full' ? 'page-wide' : '', className ?? ''];
  return (
    <div className={classes.filter((name) => name !== '').join(' ')}>
      <h1 className="page-title">{title}</h1>
      {subtitle !== undefined && subtitle !== null && <p className="page-subtitle">{subtitle}</p>}
      {children}
    </div>
  );
}

export interface PanelProps {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly actions?: ReactNode;
  readonly focusable?: boolean;
  readonly children: ReactNode;
}

export function Panel({
  id,
  title,
  description,
  actions,
  focusable = false,
  children,
}: PanelProps) {
  const headingId = `${id}-heading`;
  const heading = title !== undefined && (
    <h2 id={headingId} className="panel-title">
      {title}
    </h2>
  );
  return (
    <section
      id={id}
      className="panel"
      {...(focusable ? { tabIndex: -1 } : {})}
      {...(title === undefined ? {} : { 'aria-labelledby': headingId })}
    >
      {actions === undefined ? (
        heading
      ) : (
        <div className="panel-header">
          {heading}
          {actions}
        </div>
      )}
      {description !== undefined && <p className="panel-description">{description}</p>}
      {children}
    </section>
  );
}

export interface RowProps {
  readonly label: ReactNode;
  readonly labelId?: string;
  readonly labelFor?: string;
  readonly hint?: ReactNode;
  readonly children?: ReactNode;
}

export function Row({ label, labelId, labelFor, hint, children }: RowProps) {
  const labelProps = labelId === undefined ? {} : { id: labelId };
  return (
    <div className="row">
      <div className="row-text">
        {labelFor === undefined ? (
          <span className="row-label" {...labelProps}>
            {label}
          </span>
        ) : (
          <label className="row-label" htmlFor={labelFor} {...labelProps}>
            {label}
          </label>
        )}
        {hint !== undefined && hint !== null && hint !== false && (
          <span className="row-hint">{hint}</span>
        )}
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

export function EmptyLine({ children }: { readonly children: ReactNode }) {
  return <p className="empty-line">{children}</p>;
}
