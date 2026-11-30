import type { CardSummary } from '@tracker/core/types';
import { SessionBadge } from './SessionBadge.tsx';

export interface CardTileProps {
  readonly summary: CardSummary;
  readonly onOpen: (cardId: number) => void;
}

export function CardTile({ summary, onOpen }: CardTileProps) {
  const { card, projectName, doneCount, itemCount, latestSession } = summary;
  const lastMessage = latestSession?.lastMessage ?? '';
  return (
    <button
      type="button"
      className="tile"
      data-card-id={card.id}
      onClick={() => {
        onOpen(card.id);
      }}
    >
      <span className="tile-title">{card.title}</span>
      <span className="tile-meta">
        <span className="tile-project">{projectName}</span>
        {itemCount > 0 && (
          <span className="tile-progress">{`${String(doneCount)}/${String(itemCount)}`}</span>
        )}
      </span>
      <SessionBadge session={latestSession} />
      {lastMessage !== '' && <span className="tile-message">{lastMessage}</span>}
    </button>
  );
}
