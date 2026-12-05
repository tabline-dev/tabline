import { stateLegendEntries } from '../workbench/state-legend.ts';
import { SessionIndicator } from './SessionIndicator.tsx';

export function SessionStateLegend() {
  return (
    <dl className="state-legend">
      {stateLegendEntries.map((entry) => (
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
