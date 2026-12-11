import type { StatusTone } from '../workbench/remote-status.ts';

export function StatusIndicator({
  tone,
  label,
}: {
  readonly tone: StatusTone;
  readonly label: string;
}) {
  return (
    <span className="status-indicator" data-tone={tone}>
      <span className="status-indicator-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
