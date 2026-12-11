import {
  type CardLaunch,
  type StageState,
  stageLabels,
  stageRowsOf,
} from '../workbench/card-launches.ts';
import { LineIcon } from './LineIcon.tsx';

export interface LaunchProgressProps {
  readonly launch: CardLaunch;
  readonly onRetry: () => void;
  readonly onDismiss: () => void;
}

function StageMark({ state }: { readonly state: StageState }) {
  if (state === 'current') return <span className="launch-stage-spinner" aria-hidden="true" />;
  if (state === 'done') {
    return (
      <LineIcon className="launch-stage-icon" size={16}>
        <path d="M5 12.5l4.2 4L19 7" />
      </LineIcon>
    );
  }
  if (state === 'failed') {
    return (
      <LineIcon className="launch-stage-icon" size={16}>
        <path d="M7 7l10 10M17 7L7 17" />
      </LineIcon>
    );
  }
  return <span className="launch-stage-waiting" aria-hidden="true" />;
}

export function LaunchProgress({ launch, onRetry, onDismiss }: LaunchProgressProps) {
  return (
    <div className="launch-progress" aria-live="polite">
      <ol className="launch-stages" aria-label="Starting the session">
        {stageRowsOf(launch).map((row) => (
          <li
            key={row.stage}
            className="launch-stage"
            data-state={row.state}
            aria-current={row.state === 'current' ? 'step' : undefined}
          >
            <span className="launch-stage-mark">
              <StageMark state={row.state} />
            </span>
            {stageLabels[row.stage]}
          </li>
        ))}
      </ol>
      {launch.kind === 'failed' ? (
        <div className="launch-progress-failure">
          <p role="alert" className="error">
            {launch.error}
          </p>
          <div className="launch-progress-actions">
            <button type="button" onClick={onRetry}>
              Retry
            </button>
            <button type="button" onClick={onDismiss}>
              Dismiss
            </button>
          </div>
        </div>
      ) : (
        <p className="launch-progress-hint">Closing this tab does not stop the launch.</p>
      )}
    </div>
  );
}
