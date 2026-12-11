import type { KeyboardEvent, ReactNode } from 'react';
import { LineIcon } from './LineIcon.tsx';

export interface SidePanelHeaderProps {
  readonly title: string;
  readonly titleId?: string;
  readonly level: 1 | 2;
  readonly children?: ReactNode;
}

export function SidePanelHeader({ title, titleId, level, children }: SidePanelHeaderProps) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <div className="side-panel-header">
      <Heading id={titleId} className="side-panel-title">
        {title}
      </Heading>
      {children}
    </div>
  );
}

export interface SidePanelFilterProps {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export function SidePanelFilter({
  label,
  placeholder,
  value,
  onChange,
  onKeyDown,
}: SidePanelFilterProps) {
  return (
    <div className="side-panel-filter">
      <LineIcon className="side-panel-filter-icon" size={14}>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </LineIcon>
      <input
        type="search"
        className="side-panel-filter-input"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
