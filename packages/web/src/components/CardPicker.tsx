import type { CardSummary, Project } from '@tracker/core/types';
import {
  type KeyboardEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { addProject, createCard } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { fuzzyRank } from '../workbench/fuzzy.ts';
import { type GroupName, groupCards, groupOf, groupTitles } from '../workbench/groups.ts';
import { groupStateNames, SessionIndicator } from './SessionIndicator.tsx';

const cardRowLimit = 50;
const doneRowLimit = 20;

export interface NotificationsSetting {
  readonly enabled: boolean;
  readonly onToggle: () => void;
}

type PickerStep = 'cards' | 'projects' | 'add-project';

type PickerRow =
  | { readonly kind: 'card'; readonly summary: CardSummary; readonly group: GroupName }
  | { readonly kind: 'new-card'; readonly project: Project }
  | { readonly kind: 'command'; readonly label: string; readonly run: () => void }
  | {
      readonly kind: 'project';
      readonly projectId: number | null;
      readonly name: string;
      readonly current: boolean;
    };

interface PickerSection {
  readonly key: string;
  readonly label: string | null;
  readonly rows: readonly PickerRow[];
}

function cardRowOf(summary: CardSummary): PickerRow {
  return { kind: 'card', summary, group: groupOf(summary) };
}

function groupedCardSections(cards: readonly CardSummary[]): readonly PickerSection[] {
  let room = cardRowLimit;
  return groupCards(cards)
    .map((group) => {
      const limit = group.name === 'done' ? Math.min(room, doneRowLimit) : room;
      const rows = group.cards.slice(0, limit).map(cardRowOf);
      room -= rows.length;
      return { key: group.name, label: groupTitles[group.name], rows };
    })
    .filter((section) => section.rows.length > 0);
}

function matchingCardSections(
  cards: readonly CardSummary[],
  query: string,
): readonly PickerSection[] {
  const matches = fuzzyRank(
    query,
    cards,
    (summary) => `${summary.card.title} ${summary.projectName}`,
  );
  return [{ key: 'matches', label: null, rows: matches.slice(0, cardRowLimit).map(cardRowOf) }];
}

function containsSearch(row: PickerRow, needle: string): boolean {
  switch (row.kind) {
    case 'card':
      return [row.summary.card.title, row.summary.projectName].some((text) =>
        text.toLowerCase().includes(needle),
      );
    case 'new-card':
      return false;
    case 'command':
      return row.label.toLowerCase().includes(needle);
    case 'project':
      return row.name.toLowerCase().includes(needle);
  }
}

function defaultRowIndex(rows: readonly PickerRow[], search: string): number {
  const preferred =
    search === ''
      ? rows.findIndex((row) => row.kind === 'project' && row.current)
      : rows.findIndex((row) => containsSearch(row, search.toLowerCase()));
  return preferred === -1 ? 0 : preferred;
}

function rowKey(row: PickerRow): string {
  switch (row.kind) {
    case 'card':
      return `card-${String(row.summary.card.id)}`;
    case 'new-card':
      return `new-card-${String(row.project.id)}`;
    case 'command':
      return `command-${row.label}`;
    case 'project':
      return `project-${String(row.projectId)}`;
  }
}

interface RowContentProps {
  readonly row: PickerRow;
  readonly title: string;
  readonly showProjectNames: boolean;
}

function RowContent({ row, title, showProjectNames }: RowContentProps) {
  switch (row.kind) {
    case 'card': {
      const { card, projectName, doneCount, itemCount, latestSession } = row.summary;
      const lastMessage = row.group === 'needs-you' ? (latestSession?.lastMessage ?? '') : '';
      return (
        <>
          <SessionIndicator group={row.group} />
          <span className="picker-title">{card.title}</span>
          <span className="visually-hidden">{`, ${groupStateNames[row.group]}`}</span>
          {showProjectNames && <span className="picker-aside">{projectName}</span>}
          {itemCount > 0 && (
            <span className="picker-aside picker-progress">{`${String(doneCount)}/${String(itemCount)}`}</span>
          )}
          {lastMessage !== '' && <span className="picker-detail">{lastMessage}</span>}
        </>
      );
    }
    case 'new-card':
      return (
        <>
          <span className="picker-title">{`New card “${title}”`}</span>
          <span className="picker-aside picker-aside-wide">{` in ${row.project.name}`}</span>
        </>
      );
    case 'command':
      return <span className="picker-title picker-command">{row.label}</span>;
    case 'project':
      return (
        <>
          <span className="picker-title">{row.name}</span>
          {row.current && (
            <>
              <span className="visually-hidden">, </span>
              <span className="picker-aside picker-aside-wide">current</span>
            </>
          )}
        </>
      );
  }
}

export interface CardPickerProps {
  readonly cards: readonly CardSummary[] | null;
  readonly projects: readonly Project[] | null;
  readonly projectId: number | null;
  readonly onOpenCard: (cardId: number) => void;
  readonly onProjectChange: (projectId: number | null) => void;
  readonly onClose: () => void;
  readonly notifications?: NotificationsSetting;
}

export function CardPicker({
  cards,
  projects,
  projectId,
  onOpenCard,
  onProjectChange,
  onClose,
  notifications,
}: CardPickerProps) {
  const [step, setStep] = useState<PickerStep>('cards');
  const [query, setQuery] = useState('');
  const [chosenIndex, setChosenIndex] = useState<number | null>(null);
  const [inputMissing, setInputMissing] = useState(false);
  const { error, pending, perform, clearError } = useAction();
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const knownProjects = projects ?? [];
  const showProjectNames = projectId === null;
  const shownCards =
    cards === null || projectId === null
      ? cards
      : cards.filter((summary) => summary.card.projectId === projectId);
  const search = query.trim();

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    field.current?.focus();
    return () => {
      if (element.open && typeof element.close === 'function') element.close();
      opener?.focus();
    };
  }, [opener]);

  const attachField = useCallback((element: HTMLInputElement | null) => {
    field.current = element;
    element?.focus();
  }, []);

  const goTo = (next: PickerStep) => {
    setStep(next);
    setQuery('');
    setChosenIndex(null);
    setInputMissing(false);
    clearError();
  };

  const commands: readonly PickerRow[] = [
    {
      kind: 'command',
      label: 'Switch project…',
      run: () => {
        goTo('projects');
      },
    },
    {
      kind: 'command',
      label: 'Add project…',
      run: () => {
        goTo('add-project');
      },
    },
    ...(notifications === undefined
      ? []
      : [
          {
            kind: 'command' as const,
            label: notifications.enabled ? 'Disable notifications' : 'Enable notifications',
            run: () => {
              notifications.onToggle();
              onClose();
            },
          },
        ]),
  ];

  const sectionsOfCardsStep = (): readonly PickerSection[] => {
    const newCardProjects =
      search === ''
        ? []
        : knownProjects.filter((project) => projectId === null || project.id === projectId);
    const cardSections =
      shownCards === null
        ? []
        : search === ''
          ? groupedCardSections(shownCards)
          : matchingCardSections(shownCards, search);
    const matchingCommands =
      search === ''
        ? commands
        : fuzzyRank(search, commands, (row) => (row.kind === 'command' ? row.label : ''));
    return [
      {
        key: 'new-card',
        label: null,
        rows: newCardProjects.map((project) => ({ kind: 'new-card' as const, project })),
      },
      ...cardSections,
      { key: 'commands', label: 'Commands', rows: matchingCommands },
    ].filter((section) => section.rows.length > 0);
  };

  const sectionsOfProjectsStep = (): readonly PickerSection[] => {
    const choices: readonly PickerRow[] = [
      { kind: 'project', projectId: null, name: 'All projects', current: projectId === null },
      ...knownProjects.map((project) => ({
        kind: 'project' as const,
        projectId: project.id,
        name: project.name,
        current: project.id === projectId,
      })),
    ];
    const rows = fuzzyRank(search, choices, (row) => (row.kind === 'project' ? row.name : ''));
    return [{ key: 'projects', label: null, rows }];
  };

  const sections =
    step === 'cards' ? sectionsOfCardsStep() : step === 'projects' ? sectionsOfProjectsStep() : [];
  const rows = sections.flatMap((section) => section.rows);
  const activeIndex =
    rows.length === 0
      ? -1
      : Math.min(chosenIndex ?? defaultRowIndex(rows, search), rows.length - 1);
  const optionId = (index: number) => `${listId}-option-${String(index)}`;

  useEffect(() => {
    if (activeIndex === -1) return;
    const option = document.getElementById(`${listId}-option-${String(activeIndex)}`);
    if (option !== null && 'scrollIntoView' in option) option.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, listId]);

  const run = (row: PickerRow) => {
    switch (row.kind) {
      case 'card':
        onOpenCard(row.summary.card.id);
        return;
      case 'new-card':
        if (pending || search === '') return;
        perform(async () => {
          const view = await createCard({ projectId: row.project.id, title: search });
          onOpenCard(view.card.id);
        });
        return;
      case 'command':
        row.run();
        return;
      case 'project':
        onProjectChange(row.projectId);
        goTo('cards');
        return;
    }
  };

  const moveActive = (event: KeyboardEvent<HTMLInputElement>) => {
    if (rows.length === 0) return;
    const offsets: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };
    const offset = offsets[event.key];
    if (offset !== undefined) {
      event.preventDefault();
      setChosenIndex((activeIndex + offset + rows.length) % rows.length);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const row = rows[activeIndex];
    if (row !== undefined) run(row);
  };

  const closeOnEscape = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };

  const closeOnCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onClose();
  };

  const addTypedProject = () => {
    if (pending) return;
    if (search === '') {
      setInputMissing(true);
      return;
    }
    perform(async () => {
      const project = await addProject(search);
      onProjectChange(project.id);
      goTo('cards');
    });
  };

  const dialogNames: Readonly<Record<PickerStep, string>> = {
    cards: 'Open a card',
    projects: 'Switch project',
    'add-project': 'Add project',
  };

  return (
    <dialog
      ref={dialog}
      className="picker"
      aria-label={dialogNames[step]}
      onKeyDown={closeOnEscape}
      onCancel={closeOnCancel}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="picker-body">
        {step === 'add-project' ? (
          <form
            className="picker-form"
            onSubmit={(event) => {
              event.preventDefault();
              addTypedProject();
            }}
          >
            <input
              ref={attachField}
              className="picker-input"
              aria-label="Project path"
              placeholder="/absolute/path/to/project"
              aria-invalid={inputMissing}
              value={query}
              readOnly={pending}
              onChange={(event) => {
                setQuery(event.target.value);
                setInputMissing(false);
              }}
            />
          </form>
        ) : (
          <input
            ref={attachField}
            className="picker-input"
            role="combobox"
            aria-label={step === 'cards' ? 'Find a card' : 'Find a project'}
            placeholder={step === 'cards' ? 'Find a card or type a new title' : 'Switch to project'}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex === -1 ? undefined : optionId(activeIndex)}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setChosenIndex(null);
            }}
            onKeyDown={moveActive}
          />
        )}
        {(inputMissing || error !== null) && (
          <p role="alert" className="picker-error error">
            {inputMissing ? 'Enter the path of a project folder' : error}
          </p>
        )}
        {step === 'cards' && cards === null && <p className="picker-note">Loading…</p>}
        {step === 'cards' && shownCards?.length === 0 && search === '' && (
          <p className="picker-note">No cards</p>
        )}
        {step !== 'add-project' && (
          <div
            className="picker-list"
            role="listbox"
            id={listId}
            aria-label={step === 'cards' ? 'Cards' : 'Projects'}
          >
            {sections.map((section, sectionIndex) => {
              const firstIndex = sections
                .slice(0, sectionIndex)
                .reduce((count, earlier) => count + earlier.rows.length, 0);
              const options = section.rows.map((row, offset) => {
                const index = firstIndex + offset;
                const active = index === activeIndex;
                return (
                  <div
                    key={rowKey(row)}
                    id={optionId(index)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={active}
                    aria-disabled={row.kind === 'new-card' && pending ? true : undefined}
                    className={active ? 'picker-row picker-row-active' : 'picker-row'}
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onMouseMove={() => {
                      if (!active) setChosenIndex(index);
                    }}
                    onClick={() => {
                      run(row);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') run(row);
                    }}
                  >
                    <RowContent row={row} title={search} showProjectNames={showProjectNames} />
                  </div>
                );
              });
              return section.label === null ? (
                <div key={section.key} className="picker-section">
                  {options}
                </div>
              ) : (
                <fieldset key={section.key} className="picker-section">
                  <legend className="picker-heading">{section.label}</legend>
                  {options}
                </fieldset>
              );
            })}
          </div>
        )}
      </div>
    </dialog>
  );
}
