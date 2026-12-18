import type { ReactNode } from 'react';
import { LineIcon } from './LineIcon.tsx';

export function LeadBlock({ children }: { readonly children: ReactNode }) {
  return <div className="lead-block">{children}</div>;
}

export function LeadActionFace({
  icon,
  word,
}: {
  readonly icon: ReactNode;
  readonly word: string;
}) {
  return (
    <>
      <LineIcon className="lead-action-icon" size={16}>
        {icon}
      </LineIcon>
      <span className="lead-action-word">{word}</span>
    </>
  );
}

export function LeadValue({
  icon,
  label,
  hint,
  actions,
  children,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly hint?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <fieldset className="lead-value" aria-label={label}>
      <LineIcon className="lead-value-icon" size={16}>
        {icon}
      </LineIcon>
      <span className="lead-value-text">{children}</span>
      {actions}
      {hint !== undefined && <span className="lead-hint">{hint}</span>}
    </fieldset>
  );
}
