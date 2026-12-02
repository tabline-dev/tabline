import { shortcutReference } from '../workbench/shortcuts.ts';

export function ShortcutList() {
  return (
    <dl className="shortcut-list">
      {shortcutReference.map((shortcut) => (
        <div key={shortcut.keys}>
          <dt>
            <kbd>{shortcut.keys}</kbd>
          </dt>
          <dd>{shortcut.action}</dd>
        </div>
      ))}
    </dl>
  );
}
