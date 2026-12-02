import type { Project } from '@tracker/core/types';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { addProject } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

type MenuState = 'closed' | 'choosing' | 'adding';

interface AddProjectFormProps {
  readonly onAdded: (projectId: number) => void;
  readonly onCancel: () => void;
}

function AddProjectForm({ onAdded, onCancel }: AddProjectFormProps) {
  const [path, setPath] = useState('');
  const [pathMissing, setPathMissing] = useState(false);
  const pathField = useRef<HTMLInputElement>(null);
  const { error, pending, perform } = useAction();
  useEffect(() => {
    pathField.current?.focus();
  }, []);
  return (
    <form
      className="project-menu-popup add-project"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = path.trim();
        if (trimmed === '') {
          setPathMissing(true);
          return;
        }
        perform(async () => {
          const project = await addProject(trimmed);
          onAdded(project.id);
        });
      }}
    >
      <input
        ref={pathField}
        aria-label="Project path"
        placeholder="/absolute/path/to/project"
        aria-invalid={pathMissing}
        value={path}
        onChange={(event) => {
          setPath(event.target.value);
          setPathMissing(false);
        }}
      />
      <button type="submit" disabled={pending}>
        Add
      </button>
      {(pathMissing || error !== null) && (
        <p role="alert" className="error">
          {pathMissing ? 'Enter the path of a project folder' : error}
        </p>
      )}
    </form>
  );
}

function moveFocusWithin(menu: HTMLElement, key: string): boolean {
  const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  const current = items.findIndex((item) => item === document.activeElement);
  const targets: Readonly<Record<string, number>> = {
    ArrowDown: (current + 1) % items.length,
    ArrowUp: (current - 1 + items.length) % items.length,
    Home: 0,
    End: items.length - 1,
  };
  const target = targets[key];
  if (target === undefined) return false;
  items[target]?.focus();
  return true;
}

export interface ProjectMenuProps {
  readonly projects: readonly Project[];
  readonly projectId: number | null;
  readonly onChange: (projectId: number | null) => void;
}

export function ProjectMenu({ projects, projectId, onChange }: ProjectMenuProps) {
  const [state, setState] = useState<MenuState>('closed');
  const root = useRef<HTMLDivElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const currentName = projects.find((project) => project.id === projectId)?.name ?? 'All projects';
  useEffect(() => {
    if (state === 'choosing')
      menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  }, [state]);
  useEffect(() => {
    if (state === 'closed') return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setState('closed');
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [state]);
  const closeAndRefocus = () => {
    setState('closed');
    toggleButton.current?.focus();
  };
  const choose = (next: number | null) => {
    onChange(next);
    closeAndRefocus();
  };
  const options: readonly { readonly id: number | null; readonly name: string }[] = [
    { id: null, name: 'All projects' },
    ...projects,
  ];
  return (
    <div className="project-menu" ref={root}>
      <button
        ref={toggleButton}
        type="button"
        className="status-item"
        aria-haspopup="menu"
        aria-expanded={state === 'choosing'}
        aria-label={`Project filter: ${currentName}`}
        onClick={() => {
          setState(state === 'closed' ? 'choosing' : 'closed');
        }}
      >
        {currentName}
      </button>
      {state === 'choosing' && (
        <div
          ref={menu}
          role="menu"
          aria-label="Project filter"
          className="project-menu-popup"
          tabIndex={-1}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node && root.current?.contains(next) === true)) {
              setState('closed');
            }
          }}
          onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              closeAndRefocus();
              return;
            }
            if (menu.current !== null && moveFocusWithin(menu.current, event.key)) {
              event.preventDefault();
            }
          }}
        >
          {options.map((option) => (
            <button
              key={option.id ?? 'all'}
              type="button"
              role="menuitemradio"
              aria-checked={option.id === projectId}
              tabIndex={-1}
              onClick={() => {
                choose(option.id);
              }}
            >
              {option.name}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              setState('adding');
            }}
          >
            Add project…
          </button>
        </div>
      )}
      {state === 'adding' && <AddProjectForm onAdded={choose} onCancel={closeAndRefocus} />}
    </div>
  );
}
