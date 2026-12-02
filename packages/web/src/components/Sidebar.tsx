import type { CardSummary, Project } from '@tracker/core/types';
import { type KeyboardEvent, type Ref, useState } from 'react';
import { type GroupName, groupCards, groupOrder, groupTitles } from '../workbench/groups.ts';
import { focusContextOf } from '../workbench/shortcuts.ts';
import { readStored, writeStored } from '../workbench/stored.ts';
import { groupStateNames, SessionIndicator } from './SessionIndicator.tsx';
import { SidebarNewCard } from './SidebarNewCard.tsx';

const collapsedKey = 'tracker.collapsed';
const collapsedByDefault: readonly GroupName[] = ['done'];

function isGroupName(value: unknown): value is GroupName {
  return groupOrder.some((name) => name === value);
}

function storedCollapsedGroups(): readonly GroupName[] {
  const raw = readStored(collapsedKey);
  if (raw === null) return collapsedByDefault;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isGroupName) : collapsedByDefault;
  } catch {
    return collapsedByDefault;
  }
}

function cardCountLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'card' : 'cards'}`;
}

interface SidebarRowProps {
  readonly summary: CardSummary;
  readonly group: GroupName;
  readonly active: boolean;
  readonly showProjectName: boolean;
  readonly onOpen: (cardId: number) => void;
}

function SidebarRow({ summary, group, active, showProjectName, onOpen }: SidebarRowProps) {
  const { card, projectName, doneCount, itemCount, latestSession } = summary;
  const detail =
    group === 'needs-you' ? (latestSession?.lastMessage ?? '') : showProjectName ? projectName : '';
  return (
    <li>
      <button
        type="button"
        className="row"
        data-card-id={card.id}
        aria-current={active ? 'true' : undefined}
        onClick={() => {
          onOpen(card.id);
        }}
      >
        <SessionIndicator group={group} />
        <span className="row-title">{card.title}</span>
        <span className="visually-hidden">{`, ${groupStateNames[group]}`}</span>
        {itemCount > 0 && (
          <span className="row-progress">{`${String(doneCount)}/${String(itemCount)}`}</span>
        )}
        {detail !== '' && <span className="row-detail">{detail}</span>}
      </button>
    </li>
  );
}

export interface SidebarProps {
  readonly id: string;
  readonly hidden: boolean;
  readonly ref?: Ref<HTMLElement>;
  readonly onDismiss?: (() => void) | null;
  readonly cards: readonly CardSummary[] | null;
  readonly activeCardId: number | null;
  readonly showProjectNames: boolean;
  readonly onOpen: (cardId: number) => void;
  readonly projects: readonly Project[] | null;
  readonly preferredProjectId: number | null;
  readonly onCreated: (cardId: number) => void;
}

export function Sidebar({
  id,
  hidden,
  ref,
  onDismiss = null,
  cards,
  activeCardId,
  showProjectNames,
  onOpen,
  projects,
  preferredProjectId,
  onCreated,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(storedCollapsedGroups);
  const toggle = (name: GroupName) => {
    const next = collapsed.includes(name)
      ? collapsed.filter((candidate) => candidate !== name)
      : [...collapsed, name];
    setCollapsed(next);
    writeStored(collapsedKey, JSON.stringify(next));
  };
  const groups = cards === null ? [] : groupCards(cards);
  const dismissOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (onDismiss === null || event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.target instanceof Element && focusContextOf(event.target) === 'text-field') return;
    event.preventDefault();
    onDismiss();
  };
  return (
    <aside
      className="sidebar"
      id={id}
      hidden={hidden}
      ref={ref}
      aria-label="Cards"
      onKeyDown={dismissOnEscape}
    >
      {cards === null && <p className="sidebar-empty">Loading…</p>}
      {cards?.length === 0 && <p className="sidebar-empty">No cards</p>}
      {groups.map((group) => {
        const expanded = !collapsed.includes(group.name);
        const title = groupTitles[group.name];
        return (
          <section key={group.name} className="group">
            <h2 className="group-heading">
              <button
                type="button"
                className="group-header"
                aria-expanded={expanded}
                aria-label={`${title}, ${cardCountLabel(group.cards.length)}`}
                onClick={() => {
                  toggle(group.name);
                }}
              >
                <span className="group-title">{title}</span>
                <span className="group-count">{group.cards.length}</span>
              </button>
            </h2>
            {expanded && (
              <ul className="rows">
                {group.cards.map((summary) => (
                  <SidebarRow
                    key={summary.card.id}
                    summary={summary}
                    group={group.name}
                    active={summary.card.id === activeCardId}
                    showProjectName={showProjectNames}
                    onOpen={onOpen}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {projects !== null && (
        <SidebarNewCard
          projects={projects}
          preferredProjectId={preferredProjectId}
          onCreated={onCreated}
        />
      )}
    </aside>
  );
}
