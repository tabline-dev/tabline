export interface TreeLeafInput<T> {
  readonly key: string;
  readonly folder: string;
  readonly item: T;
}

export interface TreeFolder<T> {
  readonly kind: 'folder';
  readonly key: string;
  readonly path: string;
  readonly label: string;
  readonly sessionCount: number;
  readonly children: readonly TreeNode<T>[];
}

export interface TreeSession<T> {
  readonly kind: 'session';
  readonly key: string;
  readonly item: T;
}

export type TreeNode<T> = TreeFolder<T> | TreeSession<T>;

export interface VisibleTreeRow<T> {
  readonly node: TreeNode<T>;
  readonly level: number;
  readonly position: number;
  readonly setSize: number;
  readonly parentKey: string | null;
  readonly expanded: boolean | null;
}

export type TreeKeyAction =
  | { readonly kind: 'move'; readonly index: number }
  | { readonly kind: 'expand'; readonly key: string }
  | { readonly kind: 'collapse'; readonly key: string }
  | { readonly kind: 'choose'; readonly index: number };

const collapseFromSessionCount = 30;

interface FolderDraft<T> {
  readonly path: string;
  readonly folders: Map<string, FolderDraft<T>>;
  readonly sessions: TreeSession<T>[];
}

function segmentsOf(folder: string): string[] {
  return folder.split('/').filter((segment) => segment !== '');
}

function childPath(parent: string, segment: string): string {
  return parent === '/' ? `/${segment}` : `${parent}/${segment}`;
}

function draftOf<T>(leaves: readonly TreeLeafInput<T>[]): FolderDraft<T> {
  const root: FolderDraft<T> = { path: '/', folders: new Map(), sessions: [] };
  for (const leaf of leaves) {
    let folder = root;
    for (const segment of segmentsOf(leaf.folder)) {
      let next = folder.folders.get(segment);
      if (next === undefined) {
        next = { path: childPath(folder.path, segment), folders: new Map(), sessions: [] };
        folder.folders.set(segment, next);
      }
      folder = next;
    }
    folder.sessions.push({ kind: 'session', key: leaf.key, item: leaf.item });
  }
  return root;
}

function mergedDown<T>(draft: FolderDraft<T>): FolderDraft<T> {
  let folder = draft;
  while (folder.sessions.length === 0 && folder.folders.size === 1) {
    const [only] = folder.folders.values();
    if (only === undefined) break;
    folder = only;
  }
  return folder;
}

export function shownPathOf(path: string, home: string | null): string {
  if (home === null || home === '/' || home === '') return path;
  if (path === home) return '~';
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

function finish<T>(draft: FolderDraft<T>, label: string): TreeFolder<T> {
  const folders = [...draft.folders.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, child]) => {
      const merged = mergedDown(child);
      return finish(merged, merged.path.slice(draft.path === '/' ? 1 : draft.path.length + 1));
    });
  return {
    kind: 'folder',
    key: draft.path,
    path: draft.path,
    label,
    sessionCount:
      draft.sessions.length + folders.reduce((total, folder) => total + folder.sessionCount, 0),
    children: [...draft.sessions, ...folders],
  };
}

export function buildSessionTree<T>(
  leaves: readonly TreeLeafInput<T>[],
  home: string | null,
): readonly TreeNode<T>[] {
  const root = draftOf(leaves);
  if (root.sessions.length > 0) return [finish(root, '/')];
  return [...root.folders.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, child]) => {
      const merged = mergedDown(child);
      return finish(merged, shownPathOf(merged.path, home));
    });
}

export function visibleTreeRows<T>(
  nodes: readonly TreeNode<T>[],
  isExpanded: (key: string) => boolean,
): readonly VisibleTreeRow<T>[] {
  const rows: VisibleTreeRow<T>[] = [];
  const visit = (siblings: readonly TreeNode<T>[], level: number, parentKey: string | null) => {
    siblings.forEach((node, index) => {
      const expanded = node.kind === 'folder' ? isExpanded(node.key) : null;
      rows.push({
        node,
        level,
        position: index + 1,
        setSize: siblings.length,
        parentKey,
        expanded,
      });
      if (node.kind === 'folder' && expanded === true) visit(node.children, level + 1, node.key);
    });
  };
  visit(nodes, 1, null);
  return rows;
}

export function collapsedByDefault(sessionCount: number): boolean {
  return sessionCount >= collapseFromSessionCount;
}

export function ancestorKeysOf<T>(nodes: readonly TreeNode<T>[], key: string): readonly string[] {
  for (const node of nodes) {
    if (node.kind === 'session') {
      if (node.key === key) return [];
      continue;
    }
    if (node.key === key) return [];
    const inside = ancestorKeysOf(node.children, key);
    if (inside.length > 0 || node.children.some((child) => child.key === key)) {
      return [node.key, ...inside];
    }
  }
  return [];
}

function toggleOf<T>(row: VisibleTreeRow<T>): TreeKeyAction {
  return row.expanded === true
    ? { kind: 'collapse', key: row.node.key }
    : { kind: 'expand', key: row.node.key };
}

export function treeKeyAction<T>(
  rows: readonly VisibleTreeRow<T>[],
  activeIndex: number,
  key: string,
): TreeKeyAction | null {
  const row = rows[activeIndex];
  if (row === undefined) return null;
  const last = rows.length - 1;
  switch (key) {
    case 'ArrowDown':
      return { kind: 'move', index: Math.min(activeIndex + 1, last) };
    case 'ArrowUp':
      return { kind: 'move', index: Math.max(activeIndex - 1, 0) };
    case 'Home':
      return { kind: 'move', index: 0 };
    case 'End':
      return { kind: 'move', index: last };
    case 'ArrowRight':
      if (row.node.kind === 'session') return null;
      return row.expanded === true
        ? { kind: 'move', index: Math.min(activeIndex + 1, last) }
        : { kind: 'expand', key: row.node.key };
    case 'ArrowLeft': {
      if (row.expanded === true) return { kind: 'collapse', key: row.node.key };
      const parentIndex = rows.findIndex((candidate) => candidate.node.key === row.parentKey);
      return parentIndex === -1 ? null : { kind: 'move', index: parentIndex };
    }
    case 'Enter':
      return row.node.kind === 'session' ? { kind: 'choose', index: activeIndex } : toggleOf(row);
    default:
      return null;
  }
}
