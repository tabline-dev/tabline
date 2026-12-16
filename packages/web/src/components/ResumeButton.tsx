export const resumingLabel = 'Resuming…';

export interface ResumeButtonProps {
  readonly label: string;
  readonly resuming: boolean;
  readonly disabled: boolean;
  readonly onResume: () => void;
  readonly describedBy?: string;
}

export function ResumeButton({
  label,
  resuming,
  disabled,
  onResume,
  describedBy,
}: ResumeButtonProps) {
  return (
    <button
      type="button"
      className="resume-button"
      disabled={disabled || resuming}
      {...(resuming ? { 'aria-busy': true } : {})}
      {...(describedBy === undefined ? {} : { 'aria-describedby': describedBy })}
      onClick={onResume}
    >
      {resuming && <span className="indicator indicator-spinner" aria-hidden="true" />}
      {resuming ? resumingLabel : label}
    </button>
  );
}
