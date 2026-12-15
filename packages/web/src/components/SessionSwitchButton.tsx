import type { Ref } from 'react';
import { type GroupName, groupTitles } from '../workbench/groups.ts';
import { SessionIcon } from './SessionIcon.tsx';
import { SessionIndicator, stateNameOf } from './SessionIndicator.tsx';

export interface SessionSwitchButtonProps {
  readonly title: string;
  readonly group: GroupName | null;
  readonly agents?: number;
  readonly icon: string | null;
  readonly onOpen: () => void;
  readonly ref?: Ref<HTMLButtonElement>;
}

export function SessionSwitchButton({
  title,
  group,
  agents = 0,
  icon,
  onOpen,
  ref,
}: SessionSwitchButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="session-switch"
      aria-haspopup="dialog"
      aria-label={group === null ? title : `${title}, ${stateNameOf(group, agents)}`}
      title={group === null ? undefined : groupTitles[group]}
      onClick={onOpen}
    >
      <SessionIcon icon={icon} />
      <span className="session-switch-title">{title}</span>
      {group !== null && <SessionIndicator group={group} agents={agents} />}
    </button>
  );
}
