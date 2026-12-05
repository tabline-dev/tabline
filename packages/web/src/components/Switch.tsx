export interface SwitchProps {
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly labelShown?: boolean;
}

export function Switch({ label, description, checked, onChange, labelShown = true }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="pane-switch"
      aria-checked={checked}
      {...(labelShown ? {} : { 'aria-label': label })}
      {...(description === undefined ? {} : { title: description })}
      onClick={() => {
        onChange(!checked);
      }}
    >
      <span className="pane-switch-track" aria-hidden="true">
        <span className="pane-switch-thumb" />
      </span>
      {labelShown && label}
    </button>
  );
}
