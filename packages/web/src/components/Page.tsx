import type { ReactNode } from 'react';

export interface PageProps {
  readonly title: string;
  readonly subtitle?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Page({ title, subtitle, className, children }: PageProps) {
  return (
    <div className={className === undefined ? 'page' : `page ${className}`}>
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
  readonly children: ReactNode;
}

export function Panel({ id, title, description, children }: PanelProps) {
  const headingId = `${id}-heading`;
  return (
    <section
      id={id}
      className="panel"
      tabIndex={-1}
      {...(title === undefined ? {} : { 'aria-labelledby': headingId })}
    >
      {title !== undefined && (
        <h2 id={headingId} className="panel-title">
          {title}
        </h2>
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
