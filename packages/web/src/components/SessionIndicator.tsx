import type { GroupName } from '../workbench/groups.ts';

const indicatorClasses: Readonly<Record<GroupName, string>> = {
  working: 'indicator-spinner',
  'needs-you': 'indicator-breathing',
  idle: 'indicator-still',
  backlog: 'indicator-still',
  done: 'indicator-hollow',
};

export const groupStateNames: Readonly<Record<GroupName, string>> = {
  'needs-you': 'needs you',
  working: 'working',
  idle: 'idle',
  backlog: 'backlog',
  done: 'done',
};

export function SessionIndicator({ group }: { readonly group: GroupName }) {
  return <span className={`indicator ${indicatorClasses[group]}`} aria-hidden="true" />;
}
