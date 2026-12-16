import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from 'react';
import type { StatusTone } from '../workbench/remote-status.ts';
import { SidePanelHeader } from './SidePanel.tsx';

export interface CategoryStatus {
  readonly tone: StatusTone;
  readonly word: string;
}

export type CategoryStatuses<Category extends string> = Readonly<
  Partial<Record<Category, CategoryStatus>>
>;

export type CategoryBadges<Category extends string> = Readonly<Partial<Record<Category, string>>>;

interface CategoryTreeProps<Category extends string> {
  readonly label: string;
  readonly categories: readonly Category[];
  readonly titles: Readonly<Record<Category, string>>;
  readonly icons: Readonly<Record<Category, ReactNode>>;
  readonly selected: Category;
  readonly matched: ReadonlySet<Category> | null;
  readonly statuses: CategoryStatuses<Category> | undefined;
  readonly badges: CategoryBadges<Category> | undefined;
  readonly onSelect: (category: Category) => void;
}

function indexAfter(key: string, index: number, lastIndex: number): number | null {
  if (key === 'ArrowDown' || key === 'ArrowRight') return Math.min(index + 1, lastIndex);
  if (key === 'ArrowUp' || key === 'ArrowLeft') return Math.max(index - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return lastIndex;
  return null;
}

function CategoryTree<Category extends string>({
  label,
  categories,
  titles,
  icons,
  selected,
  matched,
  statuses,
  badges,
  onSelect,
}: CategoryTreeProps<Category>) {
  const items = useRef(new Map<Category, HTMLDivElement>());
  useEffect(() => {
    items.current.get(selected)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  const moveFrom = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    const nextIndex = indexAfter(event.key, index, categories.length - 1);
    const next = nextIndex === null ? undefined : categories[nextIndex];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(next);
    items.current.get(next)?.focus();
  };
  return (
    <div className="category-tree" role="tree" aria-label={label}>
      {categories.map((category, index) => {
        const isSelected = category === selected;
        const status = statuses?.[category];
        const badge = badges?.[category];
        const remark = status?.word ?? badge;
        const classes = [
          'category-tree-item',
          'side-panel-item',
          isSelected ? 'category-tree-item-selected side-panel-item-selected' : '',
          matched !== null && !matched.has(category) ? 'category-tree-item-unmatched' : '',
        ];
        return (
          <div
            key={category}
            ref={(element) => {
              if (element === null) items.current.delete(category);
              else items.current.set(category, element);
            }}
            role="treeitem"
            data-tour={`category-${category}`}
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            aria-label={
              remark === undefined ? undefined : `${titles[category]}, ${remark.toLowerCase()}`
            }
            className={classes.filter((name) => name !== '').join(' ')}
            onClick={() => {
              onSelect(category);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(category);
                return;
              }
              moveFrom(event, index);
            }}
          >
            {icons[category]}
            <span className="category-tree-title">{titles[category]}</span>
            {status !== undefined && (
              <span className="category-status-dot" data-tone={status.tone} />
            )}
            {badge !== undefined && <span className="category-badge">{badge}</span>}
          </div>
        );
      })}
    </div>
  );
}

export interface CategoryEditorProps<Category extends string> {
  readonly title: string;
  readonly categories: readonly Category[];
  readonly titles: Readonly<Record<Category, string>>;
  readonly icons: Readonly<Record<Category, ReactNode>>;
  readonly selected: Category;
  readonly matched?: ReadonlySet<Category> | null;
  readonly statuses?: CategoryStatuses<Category>;
  readonly badges?: CategoryBadges<Category>;
  readonly onSelect: (category: Category) => void;
  readonly search?: ReactNode;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}

export function CategoryEditor<Category extends string>({
  title,
  categories,
  titles,
  icons,
  selected,
  matched = null,
  statuses,
  badges,
  onSelect,
  search,
  aside,
  children,
}: CategoryEditorProps<Category>) {
  const titleId = useId();
  return (
    <div className="category-frame">
      <div className="category-editor">
        <nav className="category-nav side-panel" aria-labelledby={titleId}>
          <SidePanelHeader title={title} titleId={titleId} level={1} />
          {search}
          <CategoryTree
            label={`${title} categories`}
            categories={categories}
            titles={titles}
            icons={icons}
            selected={selected}
            matched={matched}
            statuses={statuses}
            badges={badges}
            onSelect={onSelect}
          />
        </nav>
        <div className="category-main raised-panel">
          <div className="category-content">
            <div className="category-page">{children}</div>
          </div>
        </div>
        {aside}
      </div>
    </div>
  );
}
