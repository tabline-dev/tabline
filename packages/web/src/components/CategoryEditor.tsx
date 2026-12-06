import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from 'react';

interface CategoryTreeProps<Category extends string> {
  readonly label: string;
  readonly categories: readonly Category[];
  readonly titles: Readonly<Record<Category, string>>;
  readonly selected: Category;
  readonly matched: ReadonlySet<Category> | null;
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
  selected,
  matched,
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
        const classes = [
          'category-tree-item',
          isSelected ? 'category-tree-item-selected' : '',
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
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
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
            {titles[category]}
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
  readonly selected: Category;
  readonly matched?: ReadonlySet<Category> | null;
  readonly onSelect: (category: Category) => void;
  readonly bar: ReactNode;
  readonly children: ReactNode;
}

export function CategoryEditor<Category extends string>({
  title,
  categories,
  titles,
  selected,
  matched = null,
  onSelect,
  bar,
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
          <CategoryTree
            label={`${title} categories`}
            categories={categories}
            titles={titles}
            selected={selected}
            matched={matched}
            onSelect={onSelect}
          />
        </nav>
        <div className="category-main">
          <div className="category-bar">{bar}</div>
          <div className="category-content">{children}</div>
        </div>
      </div>
    </div>
  );
}
