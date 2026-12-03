import type { GroupName } from '../workbench/groups.ts';

const indicatorClasses: Readonly<Record<GroupName, string>> = {
  working: 'indicator-spinner',
  'needs-you': 'indicator-asking',
  paused: 'indicator-paused',
  ready: 'indicator-ready',
  idle: 'indicator-still',
  backlog: 'indicator-still',
  done: 'indicator-hollow',
};

export const groupStateNames: Readonly<Record<GroupName, string>> = {
  'needs-you': 'needs you',
  working: 'working',
  paused: 'paused',
  ready: 'ready',
  idle: 'idle',
  backlog: 'backlog',
  done: 'done',
};

function QuestionMark() {
  return (
    <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
      <path d="M5.8 6.2a2.2 2.2 0 1 1 3.1 2c-.6.3-.9.7-.9 1.3v.3" />
      <circle cx="8" cy="12.2" r="0.6" />
    </svg>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}

export function SessionIndicator({ group }: { readonly group: GroupName }) {
  return (
    <span className={`indicator ${indicatorClasses[group]}`} aria-hidden="true">
      {group === 'needs-you' && <QuestionMark />}
      {group === 'ready' && <Check />}
    </span>
  );
}
