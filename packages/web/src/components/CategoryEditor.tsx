import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from 'react';
import type { StatusTone } from '../workbench/remote-status.ts';

export interface CategoryStatus {
  readonly tone: StatusTone;
  readonly word: string;
}

export type CategoryStatuses<Category extends string> = Readonly<
  Partial<Record<Category, CategoryStatus>>
>;

interface CategoryTreeProps<Category extends string> {
  readonly label: string;
  readonly categories: readonly Category[];
  readonly titles: Readonly<Record<Category, string>>;
  readonly icons: Readonly<Record<Category, ReactNode>>;
  readonly selected: Category;
  readonly matched: ReadonlySet<Category> | null;
  readonly statuses: CategoryStatuses<Category> | undefined;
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
        const classes = [
          'category-tree-item',
          'side-nav-item',
          isSelected ? 'category-tree-item-selected side-nav-item-current' : '',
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
              status === undefined ? undefined : `${titles[category]}, ${status.word.toLowerCase()}`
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
  readonly onSelect: (category: Category) => void;
  readonly search?: ReactNode;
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
  onSelect,
  search,
  children,
}: CategoryEditorProps<Category>) {
  const titleId = useId();
  return (
    <div className="category-frame">
      <div className="category-editor">
        <nav className="category-nav" aria-labelledby={titleId}>
          <h1 id={titleId} className="category-editor-title">
            {title}
          </h1>
          {search !== undefined && <div className="category-search">{search}</div>}
          <CategoryTree
            label={`${title} categories`}
            categories={categories}
            titles={titles}
            icons={icons}
            selected={selected}
            matched={matched}
            statuses={statuses}
            onSelect={onSelect}
          />
        </nav>
        <div className="category-main raised-panel">
          <div className="category-content">
            <div className="category-page">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
