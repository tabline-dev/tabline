export interface SwitchProps {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function Switch({ label, description, checked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="pane-switch"
      aria-checked={checked}
      title={description}
      onClick={() => {
        onChange(!checked);
      }}
    >
      <span className="pane-switch-track" aria-hidden="true">
        <span className="pane-switch-thumb" />
      </span>
      {label}
    </button>
  );
}
