import type { ReactNode } from 'react';

export function LeadBlock({ children }: { readonly children: ReactNode }) {
  return <div className="lead-block">{children}</div>;
}

export function LeadValue({
  label,
  hint,
  action,
  children,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <fieldset className="lead-value" aria-label={label}>
      <div className="lead-value-line" data-action={action !== undefined}>
        <span className="lead-value-text">{children}</span>
        {action}
      </div>
      {hint !== undefined && <span className="lead-hint">{hint}</span>}
    </fieldset>
  );
}
