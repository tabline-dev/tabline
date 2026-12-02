import type { Project } from '@tracker/core/types';
import { useEffect, useRef, useState } from 'react';
import { createCard } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

interface NewCardFormProps {
  readonly projects: readonly Project[];
  readonly filterProjectId: number | null;
  readonly defaultProjectId: number;
  readonly onCreated: (cardId: number) => void;
  readonly onCancel: () => void;
}

function NewCardForm({
  projects,
  filterProjectId,
  defaultProjectId,
  onCreated,
  onCancel,
}: NewCardFormProps) {
  const [title, setTitle] = useState('');
  const [titleMissing, setTitleMissing] = useState(false);
  const [seenFilter, setSeenFilter] = useState(filterProjectId);
  const [chosenProjectId, setChosenProjectId] = useState<number | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const { error, pending, perform } = useAction();
  useEffect(() => {
    titleField.current?.focus();
  }, []);
  if (seenFilter !== filterProjectId) {
    setSeenFilter(filterProjectId);
    setChosenProjectId(null);
  }
  const projectId = chosenProjectId ?? defaultProjectId;
  return (
    <form
      className="sidebar-new-card-form"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = title.trim();
        if (trimmed === '') {
          setTitleMissing(true);
          return;
        }
        perform(async () => {
          const view = await createCard({ projectId, title: trimmed });
          onCreated(view.card.id);
        });
      }}
    >
      <input
        ref={titleField}
        aria-label="New card title"
        placeholder="Card title"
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
      <button type="submit" disabled={pending}>
        Create
      </button>
      {(titleMissing || error !== null) && (
        <p role="alert" className="error">
          {titleMissing ? 'Enter a title for the card' : error}
        </p>
      )}
    </form>
  );
}

export interface SidebarNewCardProps {
  readonly projects: readonly Project[];
  readonly preferredProjectId: number | null;
  readonly onCreated: (cardId: number) => void;
}

export function SidebarNewCard({ projects, preferredProjectId, onCreated }: SidebarNewCardProps) {
  const [expanded, setExpanded] = useState(false);
  const expandButton = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);
  useEffect(() => {
    if (!expanded && wasExpanded.current) expandButton.current?.focus();
    wasExpanded.current = expanded;
  }, [expanded]);
  const defaultProjectId = preferredProjectId ?? projects[0]?.id ?? null;
  if (defaultProjectId === null) {
    return (
      <p className="sidebar-hint">Add a project or start a Claude Code session to create cards.</p>
    );
  }
  if (expanded) {
    return (
      <NewCardForm
        projects={projects}
        filterProjectId={preferredProjectId}
        defaultProjectId={defaultProjectId}
        onCreated={(cardId) => {
          setExpanded(false);
          onCreated(cardId);
        }}
        onCancel={() => {
          setExpanded(false);
        }}
      />
    );
  }
  return (
    <button
      ref={expandButton}
      type="button"
      className="sidebar-new-card"
      aria-label="New card"
      onClick={() => {
        setExpanded(true);
      }}
    >
      + New card
    </button>
  );
}
