import type { PlanItem, PlanList } from '@tracker/core/types';
import { type KeyboardEvent, type RefObject, useEffect, useRef } from 'react';
import { highlightedSegments } from '../workbench/file-search.ts';
import { type StepSearchResult, stepsMatching } from '../workbench/step-search.ts';
import { LineIcon } from './LineIcon.tsx';

export function SearchGlyph({ size }: { readonly size: number }) {
  return (
    <LineIcon className="search-glyph" size={size}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </LineIcon>
  );
}

export function StepSearchButton({
  ref,
  open,
  onOpen,
}: {
  readonly ref: RefObject<HTMLButtonElement | null>;
  readonly open: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="pane-button"
      aria-label="Search steps"
      title="Search steps"
      aria-pressed={open}
      onClick={onOpen}
    >
      <SearchGlyph size={14} />
    </button>
  );
}

function MarkedText({ text, query }: { readonly text: string; readonly query: string }) {
  return (
    <>
      {highlightedSegments(text, query).map((segment) =>
        segment.matched ? (
          <mark key={segment.start}>{segment.text}</mark>
        ) : (
          <span key={segment.start}>{segment.text}</span>
        ),
      )}
    </>
  );
}

export interface StepSearchProps {
  readonly lists: readonly PlanList[];
  readonly items: readonly PlanItem[];
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly onClose: () => void;
  readonly onChoose: (result: StepSearchResult) => void;
}

export function StepSearchField({
  query,
  onQueryChange,
  onClose,
  onChoose,
  lists,
  items,
}: StepSearchProps) {
  const field = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLOListElement>(null);
  const found = stepsMatching(lists, items, query);
  useEffect(() => {
    field.current?.focus();
  }, []);
  const resultButtons = () => [
    ...(resultList.current?.querySelectorAll<HTMLButtonElement>('.step-search-result') ?? []),
  ];
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
  const moveFromField = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      resultButtons()[0]?.focus();
    } else if (event.key === 'Enter') {
      const first = found[0];
      if (first === undefined) return;
      event.preventDefault();
      onChoose(first);
    }
  };
  const moveAmongResults = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
    if (next < 0) field.current?.focus();
    else resultButtons()[next]?.focus();
  };
  const showsResults = query.trim() !== '';
  return (
    <search className="step-search" onKeyDown={closeOnEscape}>
      <div className="step-search-bar">
        <SearchGlyph size={16} />
        <input
          ref={field}
          type="search"
          className="step-search-field"
          aria-label="Search steps"
          placeholder="Search steps of every list"
          value={query}
          onChange={(event) => {
            onQueryChange(event.target.value);
          }}
          onKeyDown={moveFromField}
        />
        <button
          type="button"
          className="pane-button step-search-close"
          aria-label="Close search"
          title="Close search"
          onClick={onClose}
        >
          <LineIcon className="close-glyph" size={14}>
            <path d="M6 6l12 12M18 6L6 18" />
          </LineIcon>
        </button>
      </div>
      {showsResults &&
        (found.length === 0 ? (
          <p className="muted step-search-empty">No steps match</p>
        ) : (
          <ol ref={resultList} className="step-search-results" aria-label="Found steps">
            {found.map((result, index) => (
              <li
                key={result.key}
                className={result.done ? 'step-search-row step-search-done' : 'step-search-row'}
              >
                <button
                  type="button"
                  className="step-search-result"
                  aria-label={`Step ${result.number} of list ${result.list.name}: ${result.text}`}
                  onClick={() => {
                    onChoose(result);
                  }}
                  onKeyDown={(event) => {
                    moveAmongResults(event, index);
                  }}
                >
                  <span className="step-search-list">{result.list.name}</span>
                  <span className="step-search-number">
                    {result.numberMatched ? <mark>{result.number}</mark> : result.number}
                  </span>
                  <span className="step-search-text">
                    <MarkedText text={result.text} query={query} />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ))}
    </search>
  );
}
