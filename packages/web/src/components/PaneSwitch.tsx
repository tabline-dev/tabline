import type { ReactNode } from 'react';

export interface SwitchedPane<Name extends string> {
  readonly name: Name;
  readonly title: string;
  readonly icon: ReactNode;
}

export function PaneSwitch<Name extends string>({
  label,
  panes,
  shown,
  onShow,
}: {
  readonly label: string;
  readonly panes: readonly SwitchedPane<Name>[];
  readonly shown: Name;
  readonly onShow: (name: Name) => void;
}) {
  return (
    <fieldset className="pane-chooser" aria-label={label}>
      {panes.map(({ name, title, icon }) => (
        <button
          key={name}
          type="button"
          className="pane-chooser-option"
          title={title}
          aria-label={title}
          aria-pressed={shown === name}
          onClick={() => {
            onShow(name);
          }}
        >
          {icon}
        </button>
      ))}
    </fieldset>
  );
}
