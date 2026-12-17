import type { ReactNode } from 'react';
import type { StatusTone } from '../workbench/remote-status.ts';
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

export interface LeadEnd {
  readonly icon: ReactNode;
  readonly title: string;
}

function EndOfLink({ icon, title }: LeadEnd) {
  return (
    <span className="lead-tile lead-end" role="img" aria-label={title}>
      <LineIcon className="lead-tile-icon" size={22}>
        {icon}
      </LineIcon>
    </span>
  );
}

export function LeadSwitch({
  label,
  link,
  from,
  to,
  checked,
  onChange,
}: {
  readonly label: string;
  readonly link: StatusTone;
  readonly from: LeadEnd;
  readonly to: LeadEnd;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  const shown = checked ? link : 'off';
  return (
    <div className="lead-link" data-link={shown}>
      <EndOfLink {...from} />
      <span className="lead-line" aria-hidden="true" />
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
        <span className="lead-tile lead-power" aria-hidden="true">
          <LineIcon className="lead-tile-icon" size={22}>
            <path d="M12 3.5v8M7 6.7a7.5 7.5 0 1 0 10 0" />
          </LineIcon>
        </span>
      </button>
      <span className="lead-reach" aria-hidden="true">
        <span className="lead-line" />
        {shown === 'problem' && (
          <>
            <LineIcon className="lead-break" size={14}>
              <path d="m6 6 12 12M18 6 6 18" />
            </LineIcon>
            <span className="lead-line" />
          </>
        )}
      </span>
      <EndOfLink {...to} />
    </div>
  );
}
