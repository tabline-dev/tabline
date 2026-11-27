import { type CardStatus, cardStatuses } from '@tracker/core/types';
import { addItem, addNote, getCard, moveItem, updateCard, updateItem } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { EditableText } from './EditableText.tsx';
import { LiveStatus } from './LiveStatus.tsx';
import { NotesFeed } from './NotesFeed.tsx';
import { PlanChecklist } from './PlanChecklist.tsx';
import { SessionHistory } from './SessionHistory.tsx';

const statusLabels: Readonly<Record<CardStatus, string>> = {
  backlog: 'Backlog',
  in_progress: 'In progress',
  done: 'Done',
};

export interface CardPanelProps {
  readonly cardId: number;
  readonly onClose: () => void;
}

export function CardPanel({ cardId, onClose }: CardPanelProps) {
  const view = useLive(`card:${String(cardId)}`, () => getCard(cardId));
  const { error, perform, performAndWait } = useAction();
  const close = (
    <button type="button" className="icon-button" aria-label="Close card" onClick={onClose}>
      ×
    </button>
  );
  if (view.status !== 'ready') {
    return (
      <aside className="panel">
        <header className="panel-header">{close}</header>
        <LiveStatus live={view} />
      </aside>
    );
  }
  const { card, project, items, notes, sessions } = view.value;
  return (
    <aside className="panel" aria-label={`Card ${card.title}`}>
      <header className="panel-header">
        <span title={project.path}>{`${project.name} · #${String(card.id)}`}</span>
        {close}
      </header>
      <EditableText
        className="panel-title"
        label="title"
        value={card.title}
        onSave={(title) => {
          perform(() => updateCard(cardId, { title }));
        }}
      />
      <select
        aria-label="Status"
        value={card.status}
        onChange={(event) => {
          const status = cardStatuses.find((candidate) => candidate === event.target.value);
          if (status !== undefined) perform(() => updateCard(cardId, { status }));
        }}
      >
        {cardStatuses.map((status) => (
          <option key={status} value={status}>
            {statusLabels[status]}
          </option>
        ))}
      </select>
      <EditableText
        multiline
        label="description"
        placeholder="Add a description"
        value={card.description}
        onSave={(description) => {
          perform(() => updateCard(cardId, { description }));
        }}
      />
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <h3>Plan</h3>
      <PlanChecklist
        items={items}
        onToggle={(itemId, done) => {
          perform(() => updateItem(cardId, itemId, { done }));
        }}
        onAdd={(text) => performAndWait(() => addItem(cardId, text))}
        onRename={(itemId, text) => {
          perform(() => updateItem(cardId, itemId, { text }));
        }}
        onMove={(itemId, to) => {
          perform(() => moveItem(cardId, itemId, to));
        }}
      />
      <h3>Notes</h3>
      <NotesFeed notes={notes} onAdd={(body) => performAndWait(() => addNote(cardId, body))} />
      <h3>Sessions</h3>
      <SessionHistory sessions={sessions} />
    </aside>
  );
}
