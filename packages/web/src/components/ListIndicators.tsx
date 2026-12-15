import type { PlanItem, PlanList } from '@tracker/core/types';
import { useEffect } from 'react';
import { type ListCounts, listsSeenAfter, listsSeenSetting } from '../workbench/list-counts.ts';
import { usePageVisible } from '../workbench/use-page-visible.ts';
import { LineIcon } from './LineIcon.tsx';

export function listCountsText({ inProgress, queued, doneUnseen }: ListCounts): string {
  return [
    inProgress > 0 ? `${String(inProgress)} in progress` : '',
    queued > 0 ? `${String(queued)} queued` : '',
    doneUnseen > 0 ? `${String(doneUnseen)} done since you looked` : '',
  ]
    .filter((text) => text !== '')
    .join(', ');
}

export function ListIndicators({ counts }: { readonly counts: ListCounts }) {
  const text = listCountsText(counts);
  if (text === '') return null;
  return (
    <span className="list-indicators" title={text} aria-hidden="true">
      {counts.inProgress > 0 && (
        <span className="list-indicator" data-kind="in-progress">
          <span className="indicator indicator-spinner" />
          {counts.inProgress}
        </span>
      )}
      {counts.queued > 0 && (
        <span className="list-indicator" data-kind="queued">
          <LineIcon className="list-indicator-icon" size={12}>
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7.5V12l3 2" />
          </LineIcon>
          {counts.queued}
        </span>
      )}
      {counts.doneUnseen > 0 && (
        <span className="list-indicator" data-kind="done">
          <LineIcon className="list-indicator-icon" size={12}>
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </LineIcon>
          {counts.doneUnseen}
        </span>
      )}
    </span>
  );
}

export function MarkListsSeen({
  lists,
  shownListIds,
  items,
  visible,
}: {
  readonly lists: readonly PlanList[];
  readonly shownListIds: readonly number[];
  readonly items: readonly PlanItem[];
  readonly visible: boolean;
}) {
  const looking = usePageVisible() && visible;
  useEffect(() => {
    const seen = listsSeenSetting.read();
    const next = listsSeenAfter(
      seen,
      lists.map((list) => list.id),
      looking ? shownListIds : [],
      items,
    );
    if (next !== seen) listsSeenSetting.write(next);
  }, [lists, shownListIds, items, looking]);
  return null;
}
