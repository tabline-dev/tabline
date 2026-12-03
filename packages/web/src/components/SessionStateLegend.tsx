import type { GroupName } from '../workbench/groups.ts';
import { SessionIndicator } from './SessionIndicator.tsx';

interface LegendEntry {
  readonly name: string;
  readonly group: GroupName;
  readonly meaning: string;
}

const legendEntries: readonly LegendEntry[] = [
  {
    name: 'Asking',
    group: 'needs-you',
    meaning:
      'Claude needs your answer or a permission. Counts as needing you and sends a notification.',
  },
  {
    name: 'Working',
    group: 'working',
    meaning: 'A prompt or a tool call is in progress, including the tool calls of subagents.',
  },
  {
    name: 'Paused',
    group: 'paused',
    meaning: 'Held at the usage limit or paused from the board until it is resumed.',
  },
  {
    name: 'Ready',
    group: 'ready',
    meaning:
      'The turn is done and Claude asked nothing. Listed under Ready on the Dashboard, with no notification.',
  },
  {
    name: 'Idle',
    group: 'idle',
    meaning: 'Claude Code reported the session idle after a finished turn.',
  },
  {
    name: 'Ended',
    group: 'idle',
    meaning: 'The session closed. Resume starts it again.',
  },
];

export function SessionStateLegend() {
  return (
    <dl className="state-legend">
      {legendEntries.map((entry) => (
        <div key={entry.name} className="state-legend-entry">
          <dt>
            <SessionIndicator group={entry.group} />
            {entry.name}
          </dt>
          <dd>{entry.meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
