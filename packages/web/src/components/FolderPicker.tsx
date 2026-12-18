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
import { createFolder, listFolders, listRecentFolders } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { breadcrumbOf, recentChoicesOf, startingPointOf } from '../workbench/folder-browser.ts';
import {
  type FolderTree,
  type FolderTreeRow,
  folderNamed,
  folderSearchOf,
  foldersAbove,
  foldersMatching,
  folderTreeRows,
  typedTargetOf,
  withFolderOpen,
} from '../workbench/folder-tree.ts';
import { pathIsInsideFolder } from '../workbench/spaces.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { useNarrowScreen } from '../workbench/use-screen.ts';
import { IconLabel, icons } from './IconLabel.tsx';
import { SheetBar } from './SheetBar.tsx';

export interface FolderPickerProps {
  readonly initialPath: string;
  readonly chosenElsewhere: readonly string[];
  readonly suggested?: readonly string[];
  readonly mustExist?: boolean;
  readonly refusal?: string | null;
  readonly busy?: boolean;
  readonly onPick: (path: string) => void;
  readonly onClose: () => void;
}

type PickerRow =
  | { readonly kind: 'quick'; readonly key: string; readonly path: string }
  | { readonly kind: 'match'; readonly key: string; readonly entry: FolderEntry }
  | { readonly kind: 'folder'; readonly key: string; readonly row: FolderTreeRow };

type Lookup =
  | { readonly kind: 'listed'; readonly listing: FolderListing }
  | { readonly kind: 'missing'; readonly path: string }
  | { readonly kind: 'failed'; readonly message: string };

interface SearchedFolder {
  readonly folder: string;
  readonly includeHidden: boolean;
  readonly folders: readonly FolderEntry[];
}

const homeFolder = '~';
const topFolder = '/';
const pickerTitle = 'Choose a folder';
const nothingSuggested: readonly string[] = [];

async function lookUpFolder(target: string, includeHidden: boolean): Promise<Lookup> {
  try {
    const listing = await listFolders(target, includeHidden);
    return listing === null ? { kind: 'missing', path: target } : { kind: 'listed', listing };
  } catch (error) {
    return { kind: 'failed', message: messageOf(error) };
  }
}

async function listingsOf(
  paths: readonly string[],
  includeHidden: boolean,
): Promise<readonly FolderListing[]> {
  const found = await Promise.all(paths.map((path) => lookUpFolder(path, includeHidden)));
  return found.flatMap((lookup) => (lookup.kind === 'listed' ? [lookup.listing] : []));
}

async function treeAround(
  listing: FolderListing,
  root: string,
  includeHidden: boolean,
): Promise<FolderTree> {
  const above = foldersAbove(listing.path, root);
  const listings = await listingsOf(above, includeHidden);
  const inside = above.length > 0 && listings.length === above.length;
  const shown = inside ? [...listings, listing] : [listing];
  return {
    root: inside ? root : listing.path,
    listings: new Map(shown.map((each) => [each.path, each])),
    expanded: new Set(shown.map((each) => each.path)),
  };
}

function mergedTrees(earlier: FolderTree | null, next: FolderTree): FolderTree {
  if (earlier === null || earlier.root !== next.root) return next;
  return {
    root: next.root,
    listings: new Map([...earlier.listings, ...next.listings]),
    expanded: new Set([...earlier.expanded, ...next.expanded]),
  };
}

function pathOfRow(row: PickerRow): string {
  if (row.kind === 'quick') return row.path;
  return row.kind === 'match' ? row.entry.path : row.row.path;
}

function labelOfRow(row: PickerRow): string {
  if (row.kind === 'quick') return row.path;
  return row.kind === 'match' ? row.entry.name : row.row.name;
}

function QuickPath({ path }: { readonly path: string }) {
  const cut = path.lastIndexOf('/') + 1;
  return (
    <>
      <span className="folder-row-parent">{path.slice(0, cut)}</span>
      <span className="picker-title">{path.slice(cut)}</span>
    </>
  );
}

export function FolderPicker({
  initialPath,
  chosenElsewhere,
  suggested = nothingSuggested,
  mustExist = false,
  refusal = null,
  busy = false,
  onPick,
  onClose,
}: FolderPickerProps) {
  const [tree, setTree] = useState<FolderTree | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [searched, setSearched] = useState<SearchedFolder | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [recent, setRecent] = useState<readonly string[]>([]);
  const [newName, setNewName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const latestRequest = useRef(0);
  const { attachField, dialogProps } = useModalPicker(onClose);
  const closable = useNarrowScreen();
  const listId = useId();
  const focusOnMount = useCallback((element: HTMLInputElement | null) => {
    element?.focus();
  }, []);

  const settleOn = useCallback((listing: FolderListing, next: FolderTree) => {
    setTree((earlier) => mergedTrees(earlier, next));
    setSelected(listing.path);
    setMissing(null);
    setTyped(listing.path);
    setActiveKey(null);
    setProblem(null);
  }, []);

  useEffect(() => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const openFirst = async () => {
      const home = await lookUpFolder(homeFolder, false);
      const start = initialPath.trim();
      const wanted = start === '' || start === homeFolder ? home : await lookUpFolder(start, false);
      const fallback =
        wanted.kind === 'listed' || wanted === home
          ? wanted
          : await lookUpFolder(startingPointOf(start).folder, false);
      const found = fallback.kind === 'listed' ? fallback : home;
      if (found.kind !== 'listed') {
        if (request !== latestRequest.current) return;
        setProblem(wanted.kind === 'failed' ? wanted.message : 'The home folder could not be read');
        return;
      }
      const root =
        home.kind === 'listed' && pathIsInsideFolder(found.listing.path, home.listing.path)
          ? home.listing.path
          : topFolder;
      const next = await treeAround(found.listing, root, false);
      if (request === latestRequest.current) settleOn(found.listing, next);
    };
    void openFirst();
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
  }, [initialPath, settleOn]);

  const open = async (target: string, includeHidden = showHidden) => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const found = await lookUpFolder(target, includeHidden);
    if (request !== latestRequest.current) return;
    if (found.kind === 'failed') {
      setProblem(found.message);
      return;
    }
    if (found.kind === 'missing') {
      setProblem(null);
      setMissing(found.path);
      setTyped(found.path);
      setActiveKey(null);
      return;
    }
    const { listing } = found;
    const root =
      tree !== null && pathIsInsideFolder(listing.path, tree.root) ? tree.root : topFolder;
    const next = await treeAround(listing, root, includeHidden);
    if (request === latestRequest.current) settleOn(listing, next);
  };

  const pickTyped = async () => {
    const found = await lookUpFolder(typedTargetOf(typed, selected), showHidden);
    if (found.kind === 'listed') onPick(found.listing.path);
    else await open(typedTargetOf(typed, selected));
  };

  const changeHidden = (includeHidden: boolean) => {
    setShowHidden(includeHidden);
    if (tree === null) return;
    void listingsOf([...tree.listings.keys()], includeHidden).then((listings) => {
      setTree((current) =>
        current === null
          ? null
          : {
              ...current,
              listings: new Map([
                ...current.listings,
                ...listings.map((listing) => [listing.path, listing] as const),
              ]),
            },
      );
    });
  };

  const create = (path: string) => {
    if (creating) return;
    setCreating(true);
    setProblem(null);
    createFolder(path)
      .then(
        async (listing) => {
          setNewName(null);
          await open(listing.path);
        },
        (error: unknown) => {
          setProblem(messageOf(error));
        },
      )
      .finally(() => {
        setCreating(false);
      });
  };

  const current = missing ?? selected;
  const searching = current !== null && typed.trim() !== current;
  const search = folderSearchOf(typed, selected);
  const searchHidden = showHidden || search.partial.startsWith('.');
  const searchFolder = searching ? search.folder : null;

  useEffect(() => {
    if (searchFolder === null) return;
    let cancelled = false;
    void lookUpFolder(searchFolder, searchHidden).then((found) => {
      if (cancelled) return;
      setSearched({
        folder: searchFolder,
        includeHidden: searchHidden,
        folders: found.kind === 'listed' ? found.listing.folders : [],
      });
    });
    return () => {
      cancelled = true;
    };
  }, [searchFolder, searchHidden]);

  const searchIsRead =
    searched !== null &&
    searched.folder === searchFolder &&
    searched.includeHidden === searchHidden;
  const matches = searchIsRead ? foldersMatching(searched.folders, search.partial) : [];
  const suggestedRows = recentChoicesOf(suggested, chosenElsewhere);
  const recentRows = recentChoicesOf(recent, [...chosenElsewhere, ...suggestedRows]);
  const quickRowsOf = (paths: readonly string[]): readonly PickerRow[] =>
    searching ? [] : paths.map((path) => ({ kind: 'quick', key: `quick:${path}`, path }));
  const quickSections = [
    { label: 'Suggested folders', rows: quickRowsOf(suggestedRows) },
    { label: 'Recent folders', rows: quickRowsOf(recentRows) },
  ].filter((section) => section.rows.length > 0);
  const quickRows = quickSections.flatMap((section) => section.rows);
  const folderRows: readonly PickerRow[] = searching
    ? matches.map((entry) => ({ kind: 'match', key: `folder:${entry.path}`, entry }))
    : tree === null
      ? []
      : folderTreeRows(tree).map((row) => ({ kind: 'folder', key: `folder:${row.path}`, row }));
  const rows = [...quickRows, ...folderRows];
  const activeIndex = rows.findIndex((row) => row.key === activeKey);
  const selectedKey = missing === null && selected !== null ? `folder:${selected}` : null;
  const shownIndex =
    activeIndex === -1 && !searching
      ? rows.findIndex((row) => row.key === selectedKey)
      : activeIndex;
  const optionId = (index: number) => `${listId}-option-${String(index)}`;
  const canPick = current !== null && !searching && !busy && (missing === null || !mustExist);
  const canPickTyped = searching && typed.trim() !== '' && !busy;
  const truncated = selected !== null && tree?.listings.get(selected)?.truncated === true;

  useEffect(() => {
    if (shownIndex === -1) return;
    document.getElementById(`${listId}-option-${String(shownIndex)}`)?.scrollIntoView({
      block: 'nearest',
    });
  }, [shownIndex, listId]);

  const run = (row: PickerRow) => {
    if (row.kind === 'quick') {
      if (!busy) onPick(row.path);
      return;
    }
    const path = pathOfRow(row);
    if (row.kind === 'folder' && row.row.expanded && path === selected && missing === null) {
      setTree((shown) => (shown === null ? null : withFolderOpen(shown, path, false)));
      return;
    }
    void open(path);
  };

  const complete = (): boolean => {
    const match = activeIndex === -1 ? matches[0] : matches[activeIndex];
    if (!searching || search.partial === '' || match === undefined) return false;
    setTyped(`${match.path}/`);
    setActiveKey(null);
    return true;
  };

  const followFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Tab' && !event.shiftKey && complete()) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const row = rows[activeIndex];
      if (row !== undefined) run(row);
      else if (searching && typed.trim() !== '') void open(typedTargetOf(typed, selected));
      else if (canPick) onPick(current);
      return;
    }
    const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (offset === 0 || rows.length === 0) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(rows.length - 1, shownIndex + offset));
    setActiveKey(rows[next]?.key ?? null);
  };

  const treeRowsOf = (sectionRows: readonly PickerRow[], firstIndex: number) =>
    sectionRows.map((row, offset) => {
      const index = firstIndex + offset;
      const active = index === activeIndex;
      const treeRow = row.kind === 'folder' ? row.row : null;
      return (
        <div
          key={row.key}
          id={optionId(index)}
          role="treeitem"
          tabIndex={-1}
          aria-label={labelOfRow(row)}
          aria-level={(treeRow?.depth ?? 0) + 1}
          aria-selected={row.key === selectedKey}
          aria-expanded={treeRow === null || treeRow.empty ? undefined : treeRow.expanded}
          className={active ? 'picker-row folder-row picker-row-active' : 'picker-row folder-row'}
          style={{ paddingInlineStart: `${String(14 + (treeRow?.depth ?? 0) * 16)}px` }}
          title={pathOfRow(row)}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            run(row);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') run(row);
          }}
        >
          {treeRow !== null && (
            <svg
              className="folder-row-chevron"
              viewBox="0 0 16 16"
              aria-hidden="true"
              focusable="false"
            >
              {!treeRow.empty && <path d={treeRow.expanded ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4'} />}
            </svg>
          )}
          <IconLabel icon={icons.folder} />
          {row.kind === 'quick' ? (
            <QuickPath path={row.path} />
          ) : (
            <span className="picker-title">{labelOfRow(row)}</span>
          )}
        </div>
      );
    });

  const createNamed = () => {
    if (newName === null || newName.trim() === '' || selected === null) return;
    create(folderNamed(selected, newName));
  };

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
        <div className="picker-search">
          <IconLabel icon={icons.search} />
          <input
            ref={attachField}
            className="picker-input"
            role="combobox"
            aria-label="Folder path"
            aria-expanded="true"
            aria-haspopup="tree"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex === -1 ? undefined : optionId(activeIndex)}
            placeholder="Type a path or a folder name"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setActiveKey(null);
              setProblem(null);
            }}
            onKeyDown={followFieldKey}
          />
        </div>
        {selected !== null && (
          <nav className="folder-picker-crumbs" aria-label="Path">
            {breadcrumbOf(selected).map((crumb, index, crumbs) => (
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
                    void open(crumb.path);
                  }}
                >
                  {crumb.label}
                </button>
              </Fragment>
            ))}
          </nav>
        )}
        {(problem ?? refusal) !== null && (
          <p role="alert" className="picker-error error">
            {problem ?? refusal}
          </p>
        )}
        {tree === null && problem === null && <p className="picker-note">Loading…</p>}
        {missing !== null && !searching && (
          <div className="folder-picker-missing">
            <p className="picker-note">{`${missing} does not exist yet.`}</p>
            <button
              type="button"
              disabled={creating}
              onClick={() => {
                create(missing);
              }}
            >
              Create this folder
            </button>
          </div>
        )}
        {truncated && <p className="picker-note">Showing the first 1000 folders only.</p>}
        <div
          className="folder-picker-choices"
          role="tree"
          id={listId}
          aria-label="Folders to choose"
        >
          {quickSections.length > 0 && (
            <div className="folder-picker-quick">
              {quickSections.map((section, index) => (
                <fieldset key={section.label} className="picker-section">
                  <legend className="picker-heading">{section.label}</legend>
                  {treeRowsOf(section.rows, index === 0 ? 0 : (quickSections[0]?.rows.length ?? 0))}
                </fieldset>
              ))}
            </div>
          )}
          {folderRows.length > 0 && (
            <fieldset className="picker-section folder-picker-tree">
              <legend className="visually-hidden">Folders</legend>
              {treeRowsOf(folderRows, quickRows.length)}
            </fieldset>
          )}
        </div>
        {searching && searchIsRead && matches.length === 0 && (
          <p className="picker-note">No folder with this name here.</p>
        )}
        {newName !== null && (
          <div className="folder-picker-new">
            <input
              ref={focusOnMount}
              aria-label={`Name of the new folder in ${selected ?? ''}`}
              placeholder="Name of the new folder"
              spellCheck={false}
              value={newName}
              onChange={(event) => {
                setNewName(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') createNamed();
                if (event.key !== 'Escape') return;
                event.preventDefault();
                event.stopPropagation();
                setNewName(null);
              }}
            />
            <button
              type="button"
              disabled={creating || newName.trim() === ''}
              onClick={createNamed}
            >
              Create
            </button>
          </div>
        )}
        <div className="folder-picker-actions">
          <button
            type="button"
            className="icon-button"
            aria-expanded={newName !== null}
            disabled={selected === null}
            onClick={() => {
              setNewName(newName === null ? '' : null);
            }}
          >
            <IconLabel icon={icons.folderPlus}>New folder</IconLabel>
          </button>
          <button
            type="button"
            className="icon-button folder-picker-hidden"
            aria-pressed={showHidden}
            onClick={() => {
              changeHidden(!showHidden);
            }}
          >
            <IconLabel icon={icons.eye}>Show hidden</IconLabel>
          </button>
          <button type="button" className="icon-button" onClick={onClose}>
            <IconLabel icon={icons.close}>Cancel</IconLabel>
          </button>
          <button
            type="button"
            className="button-primary icon-button"
            disabled={!canPick && !canPickTyped}
            onClick={() => {
              if (canPick) onPick(current);
              else void pickTyped();
            }}
          >
            <IconLabel icon={icons.check}>Choose this folder</IconLabel>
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
  readonly suggested?: readonly string[];
  readonly mustExist?: boolean;
  readonly onChange: (path: string) => void;
}

export function FolderField({
  label,
  path,
  chosenElsewhere,
  suggested = nothingSuggested,
  mustExist = false,
  onChange,
}: FolderFieldProps) {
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
          suggested={suggested}
          mustExist={mustExist}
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
