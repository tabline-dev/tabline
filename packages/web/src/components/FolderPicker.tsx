import type { FolderEntry, FolderListing } from '@tracker/core/types';
import {
  Fragment,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { listFolders, listRecentFolders } from '../api/client.ts';
import { breadcrumbOf, recentChoicesOf, startingPointOf } from '../workbench/folder-browser.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { useNarrowScreen } from '../workbench/use-screen.ts';
import { SheetBar } from './SheetBar.tsx';

export interface FolderPickerProps {
  readonly initialPath: string;
  readonly chosenElsewhere: readonly string[];
  readonly onPick: (path: string) => void;
  readonly onClose: () => void;
}

type Shown =
  | { readonly kind: 'loading' }
  | { readonly kind: 'listed'; readonly listing: FolderListing }
  | { readonly kind: 'missing'; readonly path: string };

type PickerRow =
  | { readonly kind: 'recent'; readonly key: string; readonly path: string }
  | { readonly kind: 'folder'; readonly key: string; readonly entry: FolderEntry };

const homeFolder = '~';
const pickerTitle = 'Choose a folder';

const recentRowOf = (path: string): PickerRow => ({ kind: 'recent', key: `recent:${path}`, path });
const folderRowOf = (entry: FolderEntry): PickerRow => ({
  kind: 'folder',
  key: `folder:${entry.path}`,
  entry,
});

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type Lookup =
  | { readonly kind: 'listed'; readonly listing: FolderListing }
  | { readonly kind: 'missing'; readonly path: string }
  | { readonly kind: 'failed'; readonly message: string };

async function lookUpFolder(target: string, includeHidden: boolean): Promise<Lookup> {
  try {
    const listing = await listFolders(target, includeHidden);
    return listing === null
      ? { kind: 'missing', path: target.trim() }
      : { kind: 'listed', listing };
  } catch (error) {
    return { kind: 'failed', message: messageOf(error) };
  }
}

async function lookUpFirst(targets: readonly string[], includeHidden: boolean): Promise<Lookup> {
  let found: Lookup = { kind: 'failed', message: 'No folder to open' };
  for (const target of targets) {
    found = await lookUpFolder(target, includeHidden);
    if (found.kind === 'listed') return found;
  }
  return found;
}

function shownPathOf(shown: Shown): string | null {
  if (shown.kind === 'listed') return shown.listing.path;
  if (shown.kind === 'missing') return shown.path;
  return null;
}

function nextIndex(key: string, activeIndex: number, rowCount: number): number | null {
  if (rowCount === 0) return null;
  if (key === 'ArrowDown') return Math.min(activeIndex + 1, rowCount - 1);
  if (key === 'ArrowUp') return Math.max(activeIndex - 1, 0);
  return null;
}

export function FolderPicker({ initialPath, chosenElsewhere, onPick, onClose }: FolderPickerProps) {
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [recent, setRecent] = useState<readonly string[]>([]);
  const latestRequest = useRef(0);
  const { attachField, dialogProps } = useModalPicker(onClose);
  const closable = useNarrowScreen();
  const listId = useId();

  const show = useCallback((found: Lookup, focusedName: string | null) => {
    if (found.kind === 'failed') {
      setProblem(found.message);
      return;
    }
    setProblem(null);
    setShown(found);
    if (found.kind === 'missing') {
      setActiveKey(null);
      return;
    }
    setTyped(found.listing.path);
    const focused = found.listing.folders.find((entry) => entry.name === focusedName);
    setActiveKey(focused === undefined ? null : folderRowOf(focused).key);
  }, []);

  const lookUpLatest = useCallback(
    (targets: readonly string[], focusedName: string | null, includeHidden: boolean) => {
      latestRequest.current += 1;
      const request = latestRequest.current;
      void lookUpFirst(targets, includeHidden).then((found) => {
        if (request === latestRequest.current) show(found, focusedName);
      });
    },
    [show],
  );

  useEffect(() => {
    const start = startingPointOf(initialPath);
    const fallback = start.folder === homeFolder ? [] : [homeFolder];
    lookUpLatest([start.folder, ...fallback], start.focusedName, false);
    let cancelled = false;
    listRecentFolders().then(
      (folders) => {
        if (!cancelled) setRecent(folders);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      latestRequest.current += 1;
    };
  }, [initialPath, lookUpLatest]);

  const open = (target: string, includeHidden = showHidden) => {
    lookUpLatest([target], null, includeHidden);
  };

  const listing = shown.kind === 'listed' ? shown.listing : null;
  const recentRows = recentChoicesOf(recent, chosenElsewhere).map(recentRowOf);
  const folderRows = (listing?.folders ?? []).map(folderRowOf);
  const rows = [...recentRows, ...folderRows];
  const activeIndex = rows.findIndex((row) => row.key === activeKey);
  const optionId = (index: number) => `${listId}-option-${String(index)}`;
  const currentPath = shownPathOf(shown);

  useEffect(() => {
    if (activeIndex === -1) return;
    document.getElementById(`${listId}-option-${String(activeIndex)}`)?.scrollIntoView({
      block: 'nearest',
    });
  }, [activeIndex, listId]);

  const run = (row: PickerRow) => {
    if (row.kind === 'recent') onPick(row.path);
    else open(row.entry.path);
  };

  const followFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const target = typed.trim();
      if (target !== '' && target !== currentPath) {
        open(target);
        return;
      }
      const row = rows[activeIndex];
      if (row !== undefined) run(row);
      else if (currentPath !== null) onPick(currentPath);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') return;
    const index = nextIndex(event.key, activeIndex, rows.length);
    if (index === null) return;
    event.preventDefault();
    setActiveKey(rows[index]?.key ?? null);
  };

  const optionsOf = (sectionRows: readonly PickerRow[], firstIndex: number) =>
    sectionRows.map((row, offset) => {
      const index = firstIndex + offset;
      const active = index === activeIndex;
      return (
        <div
          key={row.key}
          id={optionId(index)}
          role="option"
          tabIndex={-1}
          aria-selected={active}
          className={active ? 'picker-row picker-row-active' : 'picker-row'}
          title={row.kind === 'recent' ? row.path : row.entry.path}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onMouseMove={() => {
            if (!active) setActiveKey(row.key);
          }}
          onClick={() => {
            run(row);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') run(row);
          }}
        >
          <span className="picker-title">{row.kind === 'recent' ? row.path : row.entry.name}</span>
        </div>
      );
    });

  return (
    <dialog
      {...dialogProps}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
          event.preventDefault();
        }
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        dialogProps.onKeyDown(event);
      }}
      className="picker folder-picker"
      aria-label={pickerTitle}
    >
      {closable && <SheetBar title={pickerTitle} onClose={onClose} />}
      <div className="picker-body">
        <input
          ref={attachField}
          className="picker-input"
          role="combobox"
          aria-label="Folder path"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="none"
          aria-activedescendant={activeIndex === -1 ? undefined : optionId(activeIndex)}
          spellCheck={false}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={followFieldKey}
        />
        {listing !== null && (
          <nav className="folder-picker-crumbs" aria-label="Path">
            {breadcrumbOf(listing.path).map((crumb, index, crumbs) => (
              <Fragment key={crumb.path}>
                {index > 1 && (
                  <span className="folder-picker-crumb-separator" aria-hidden="true">
                    /
                  </span>
                )}
                <button
                  type="button"
                  aria-current={index === crumbs.length - 1 ? 'location' : undefined}
                  onClick={() => {
                    open(crumb.path);
                  }}
                >
                  {crumb.label}
                </button>
              </Fragment>
            ))}
          </nav>
        )}
        <label className="picker-check">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(event) => {
              setShowHidden(event.target.checked);
              if (listing !== null) open(listing.path, event.target.checked);
            }}
          />
          Show hidden
        </label>
        {problem !== null && (
          <p role="alert" className="picker-error error">
            {problem}
          </p>
        )}
        {shown.kind === 'loading' && problem === null && <p className="picker-note">Loading…</p>}
        {shown.kind === 'missing' && (
          <>
            <p className="picker-note">{`${shown.path} does not exist yet.`}</p>
            <p className="picker-note">Choose it to have it created when you save.</p>
          </>
        )}
        {listing?.truncated === true && (
          <p className="picker-note">Showing the first 1000 folders only.</p>
        )}
        <div className="picker-list" role="listbox" id={listId} aria-label="Folders to choose">
          {recentRows.length > 0 && (
            <fieldset className="picker-section">
              <legend className="picker-heading">Recent folders</legend>
              {optionsOf(recentRows, 0)}
            </fieldset>
          )}
          {folderRows.length > 0 && (
            <fieldset className="picker-section">
              <legend className="picker-heading">Folders</legend>
              {optionsOf(folderRows, recentRows.length)}
            </fieldset>
          )}
        </div>
        {listing !== null && folderRows.length === 0 && (
          <p className="picker-note">No folders inside.</p>
        )}
        <div className="folder-picker-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={currentPath === null}
            onClick={() => {
              if (currentPath !== null) onPick(currentPath);
            }}
          >
            Choose this folder
          </button>
        </div>
      </div>
    </dialog>
  );
}

export interface FolderFieldProps {
  readonly label: string;
  readonly path: string;
  readonly chosenElsewhere: readonly string[];
  readonly onChange: (path: string) => void;
}

export function FolderField({ label, path, chosenElsewhere, onChange }: FolderFieldProps) {
  const [picking, setPicking] = useState(false);
  const chosen = path.trim();
  return (
    <>
      <button
        type="button"
        className="folder-field"
        aria-label={`${label}: ${chosen === '' ? 'none chosen' : chosen}`}
        title={chosen === '' ? undefined : chosen}
        onClick={() => {
          setPicking(true);
        }}
      >
        {chosen === '' ? 'Choose a folder…' : chosen}
      </button>
      {picking && (
        <FolderPicker
          initialPath={path}
          chosenElsewhere={chosenElsewhere}
          onPick={(picked) => {
            onChange(picked);
            setPicking(false);
          }}
          onClose={() => {
            setPicking(false);
          }}
        />
      )}
    </>
  );
}
