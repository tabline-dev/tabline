import type { ReactNode } from 'react';
import { Switch } from './Switch.tsx';

export interface SessionSwitchRowProps {
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly children?: ReactNode;
}

export function SessionSwitchRow({
  label,
  description,
  checked,
  onChange,
  children,
}: SessionSwitchRowProps) {
  return (
    <div className="session-row">
      <span className="session-row-text">
        <span className="session-row-label">{label}</span>
        {description !== undefined && <span className="session-row-hint">{description}</span>}
        {children}
      </span>
      <Switch label={label} checked={checked} onChange={onChange} labelShown={false} />
    </div>
  );
}
