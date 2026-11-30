import type { Project } from '@tracker/core/types';
import { useState } from 'react';
import { createCard } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export interface NewCardFormProps {
  readonly projects: readonly Project[];
  readonly preferredProjectId: number | null;
  readonly onCreated: (cardId: number) => void;
}

export function NewCardForm({ projects, preferredProjectId, onCreated }: NewCardFormProps) {
  const [title, setTitle] = useState('');
  const [seenFilter, setSeenFilter] = useState(preferredProjectId);
  const [chosenProjectId, setChosenProjectId] = useState<number | null>(null);
  if (seenFilter !== preferredProjectId) {
    setSeenFilter(preferredProjectId);
    setChosenProjectId(null);
  }
  const [titleMissing, setTitleMissing] = useState(false);
  const { error, perform } = useAction();
  const projectId = chosenProjectId ?? preferredProjectId ?? projects[0]?.id ?? null;
  if (projectId === null) {
    return <p className="muted">Add a project or start a Claude Code session to create cards.</p>;
  }
  return (
    <form
      className="new-card"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = title.trim();
        if (trimmed === '') {
          setTitleMissing(true);
          return;
        }
        perform(async () => {
          const view = await createCard({ projectId, title: trimmed });
          setTitle('');
          onCreated(view.card.id);
        });
      }}
    >
      <input
        aria-label="New card title"
        placeholder="New card"
        aria-invalid={titleMissing}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          setTitleMissing(false);
        }}
      />
      <select
        aria-label="Project of the new card"
        value={String(projectId)}
        onChange={(event) => {
          setChosenProjectId(Number(event.target.value));
        }}
      >
        {projects.map((project) => (
          <option key={project.id} value={String(project.id)}>
            {project.name}
          </option>
        ))}
      </select>
      <button type="submit">Create</button>
      {(titleMissing || error !== null) && (
        <span role="alert" className="error">
          {titleMissing ? 'Enter a title for the card' : error}
        </span>
      )}
    </form>
  );
}
