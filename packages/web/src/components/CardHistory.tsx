import type { CardEvent, CardView } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { getCardHistory } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { type AuthorNames, authorName } from '../authors.ts';
import { dateTime } from '../time.ts';
import { cardDeedText, cardEventDetail } from '../workbench/card-event-text.ts';

interface LoadedHistory {
  readonly events: readonly CardEvent[];
  readonly hasOlder: boolean;
  readonly devices: AuthorNames['devices'];
}

function withNewest(loaded: LoadedHistory | null, newest: LoadedHistory): LoadedHistory {
  const oldestNew = newest.events.at(-1)?.id ?? 0;
  const older = loaded?.events.filter((event) => event.id < oldestNew) ?? [];
  if (older.length === 0 || loaded === null) return newest;
  return { ...newest, events: [...newest.events, ...older], hasOlder: loaded.hasOlder };
}

function EventRow({
  event,
  authors,
}: {
  readonly event: CardEvent;
  readonly authors: AuthorNames;
}) {
  const detail = cardEventDetail(event);
  return (
    <li className="card-event">
      <div>
        <span className="card-event-author">{authorName(event.by, authors)}</span>
        {` ${cardDeedText(event)}`}
      </div>
      {detail.text !== null && <div className="card-event-text">{detail.text}</div>}
      {detail.before !== null && (
        <div className="card-event-text">
          {'was: '}
          <s>{detail.before}</s>
        </div>
      )}
      <time className="card-event-time" dateTime={event.at}>
        {dateTime(event.at)}
      </time>
    </li>
  );
}

function CardEvents({ view, viewer }: { readonly view: CardView; readonly viewer: string }) {
  const cardId = view.card.id;
  const [history, setHistory] = useState<LoadedHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getCardHistory(view.card.id).then(
      ({ events, hasOlder, deviceNames }) => {
        if (!active) return;
        setError(null);
        setHistory((loaded) => withNewest(loaded, { events, hasOlder, devices: deviceNames }));
      },
      (failure: unknown) => {
        if (active) setError(messageOf(failure));
      },
    );
    return () => {
      active = false;
    };
  }, [view]);
  if (history === null) return <p className="muted">{error ?? 'Loading…'}</p>;
  if (history.events.length === 0) return <p className="muted">Nothing has been recorded yet.</p>;
  const showOlder = () => {
    const oldest = history.events.at(-1);
    if (oldest === undefined) return;
    getCardHistory(cardId, oldest.id).then(
      ({ events, hasOlder }) => {
        setHistory((loaded) =>
          loaded === null
            ? loaded
            : {
                ...loaded,
                events: [...loaded.events.filter((event) => event.id >= oldest.id), ...events],
                hasOlder,
              },
        );
      },
      (failure: unknown) => {
        setError(messageOf(failure));
      },
    );
  };
  return (
    <>
      <ol className="card-events">
        {history.events.map((event) => (
          <EventRow key={event.id} event={event} authors={{ viewer, devices: history.devices }} />
        ))}
      </ol>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {history.hasOlder && (
        <button type="button" onClick={showOlder}>
          Show older
        </button>
      )}
    </>
  );
}

export interface CardHistoryProps {
  readonly view: CardView;
  readonly viewer: string;
}

export function CardHistory({ view, viewer }: CardHistoryProps) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="session-history card-history"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary>History</summary>
      {open && <CardEvents key={view.card.id} view={view} viewer={viewer} />}
    </details>
  );
}
