import type { CardStatus } from '@tracker/core/types';
import { listCards } from '../api/client.ts';
import { useLive } from '../api/use-live.ts';
import { CardTile } from './CardTile.tsx';
import { LiveStatus } from './LiveStatus.tsx';

const columns: readonly { readonly status: CardStatus; readonly title: string }[] = [
  { status: 'backlog', title: 'Backlog' },
  { status: 'in_progress', title: 'In progress' },
  { status: 'done', title: 'Done' },
];

export interface BoardProps {
  readonly projectId: number | null;
  readonly onOpen: (cardId: number) => void;
}

export function Board({ projectId, onOpen }: BoardProps) {
  const cards = useLive(`cards:${String(projectId ?? 'all')}`, () => listCards(projectId));
  if (cards.status !== 'ready') return <LiveStatus live={cards} />;
  return (
    <div className="board">
      {columns.map((column) => {
        const inColumn = cards.value.filter((summary) => summary.card.status === column.status);
        return (
          <section key={column.status} className="column" aria-label={column.title}>
            <h2
              className="column-title"
              aria-label={`${column.title}, ${String(inColumn.length)} ${inColumn.length === 1 ? 'card' : 'cards'}`}
            >
              {column.title}
              <span className="count" aria-hidden="true">
                {inColumn.length}
              </span>
            </h2>
            {inColumn.map((summary) => (
              <CardTile key={summary.card.id} summary={summary} onOpen={onOpen} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
