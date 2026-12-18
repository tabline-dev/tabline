import { SessionRow } from './SessionSettingsSection.tsx';
import { Switch } from './Switch.tsx';

export interface SessionSwitchRowProps {
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function SessionSwitchRow({ label, description, checked, onChange }: SessionSwitchRowProps) {
  return (
    <SessionRow wide label={label} {...(description === undefined ? {} : { hint: description })}>
      <Switch label={label} checked={checked} onChange={onChange} labelShown={false} />
    </SessionRow>
  );
}
