import type { ReactNode } from 'react';
import { LineIcon } from './LineIcon.tsx';

export const boardIcon = (
  <>
    <rect x="4.5" y="5" width="15" height="10.5" rx="1.5" />
    <path d="M2.5 19h19" />
  </>
);

export const phoneIcon = (
  <>
    <rect x="7" y="3" width="10" height="18" rx="2.5" />
    <path d="M11 18h2" />
  </>
);

export const paperPlaneIcon = <path d="M20.5 4 3.5 11l6 2.5L12 20l8.5-16ZM9.5 13.5l5-4" />;

export function LeadSwitch({
  label,
  from,
  to,
  checked,
  onChange,
}: {
  readonly label: string;
  readonly from: ReactNode;
  readonly to: ReactNode;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="lead-switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => {
        onChange(!checked);
      }}
    >
      <span className="lead-switch-link" aria-hidden="true">
        <LineIcon className="lead-switch-end" size={26}>
          {from}
        </LineIcon>
        <span className="lead-switch-line" />
        <span className="lead-switch-power">
          <LineIcon className="lead-switch-power-icon" size={24}>
            <path d="M12 3.5v8M7 6.7a7.5 7.5 0 1 0 10 0" />
          </LineIcon>
        </span>
        <span className="lead-switch-line" />
        <LineIcon className="lead-switch-end" size={26}>
          {to}
        </LineIcon>
      </span>
      <span className="lead-switch-state" aria-hidden="true">
        {label} is {checked ? 'on' : 'off'}
      </span>
    </button>
  );
}
