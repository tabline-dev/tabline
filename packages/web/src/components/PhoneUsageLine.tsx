import type { UsageSnapshot } from '@tracker/core/types';
import { useId, useState } from 'react';
import { usageIsStale, usageLineOf, usageText } from '../workbench/usage.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { UsageBars } from './UsageBars.tsx';

export function PhoneUsageLine({ usage }: { readonly usage: UsageSnapshot | null }) {
  const phone = usePhoneScreen();
  const now = useMinuteClock();
  const [expanded, setExpanded] = useState(false);
  const barsId = useId();
  if (!phone || usage === null || usageText(usage) === '') return null;
  const stale = usageIsStale(usage, now);
  return (
    <div className="phone-usage">
      <button
        type="button"
        className={`phone-usage-line${stale ? ' usage-stale' : ''}`}
        aria-expanded={expanded}
        aria-controls={barsId}
        onClick={() => {
          setExpanded(!expanded);
        }}
      >
        <span className="visually-hidden">Claude usage: </span>
        {usageLineOf(usage, now)}
      </button>
      <div id={barsId} hidden={!expanded} className="phone-usage-bars">
        {expanded && <UsageBars usage={usage} now={now} />}
      </div>
    </div>
  );
}
