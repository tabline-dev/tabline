import { LineIcon } from './LineIcon.tsx';

export function NewItemTab({
  label,
  onChoose,
}: {
  readonly label: string;
  readonly onChoose: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="picker-new-session plan-list-new"
      onClick={onChoose}
    >
      <LineIcon className="plan-list-new-icon" size={14}>
        <path d="M12 5v14M5 12h14" />
      </LineIcon>
      {label}
    </button>
  );
}
