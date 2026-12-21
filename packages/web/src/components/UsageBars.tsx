import type { UsageSnapshot, UsageWindow } from '@tracker/core/types';
import { clockTime, dateTime } from '../time.ts';
import { usageIsStale, wholePercent } from '../workbench/usage.ts';

const highUsagePercent = 80;

interface UsageBarProps {
  readonly label: string;
  readonly window: UsageWindow;
  readonly resetText: string;
}

function UsageBar({ label, window, resetText }: UsageBarProps) {
  return (
    <div className="usage-bar">
      <span>{label}</span>
      <meter
        className="usage-bar-meter"
        aria-label={label}
        min={0}
        max={100}
        high={highUsagePercent}
        value={window.usedPercent}
      />
      <span>{wholePercent(window.usedPercent)}</span>
      <span className="usage-bar-reset">{resetText}</span>
    </div>
  );
}

export interface UsageBarsProps {
  readonly usage: UsageSnapshot | null;
  readonly now: number;
}

export function UsageBars({ usage, now }: UsageBarsProps) {
  if (usage === null || (usage.fiveHour === null && usage.sevenDay === null)) {
    return (
      <p className="muted usage-note">
        No usage reported yet. It appears once the status line runs `tabline statusline`.
      </p>
    );
  }
  const stale = usageIsStale(usage, now);
  return (
    <div className={`usage-bars${stale ? ' usage-stale' : ''}`}>
      {usage.fiveHour !== null && (
        <UsageBar
          label="5-hour window"
          window={usage.fiveHour}
          resetText={`resets at ${clockTime(usage.fiveHour.resetsAt)}`}
        />
      )}
      {usage.sevenDay !== null && (
        <UsageBar
          label="7-day window"
          window={usage.sevenDay}
          resetText={`resets ${dateTime(usage.sevenDay.resetsAt)}`}
        />
      )}
      {stale && <p className="usage-note">{`as of ${clockTime(usage.observedAt)}`}</p>}
    </div>
  );
}
