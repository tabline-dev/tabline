import type { Space } from '@tracker/core/types';
import { useCallback, useRef, useState } from 'react';
import { createSpace } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useFolderWillBeCreated } from '../workbench/use-folder-creation.ts';

export interface SpaceFormProps {
  readonly onCreated: (space: Space) => void;
  readonly onCancel: () => void;
  readonly className: string;
}

interface FolderRow {
  readonly key: number;
  readonly path: string;
}

export const folderPlaceholder = '/absolute/path or ~/path';

export function FolderCreationNote({ path }: { readonly path: string }) {
  const willBeCreated = useFolderWillBeCreated(path);
  return willBeCreated ? <p className="folder-creation-note">Will be created</p> : null;
}

function problemOf(name: string, folders: readonly string[]): string | null {
  if (name.trim() === '') return 'Name the space.';
  if (folders.length === 0) return 'Add at least one folder.';
  return null;
}

export function SpaceForm({ onCreated, onCancel, className }: SpaceFormProps) {
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<readonly FolderRow[]>([{ key: 0, path: '' }]);
  const nextKey = useRef(1);
  const [missing, setMissing] = useState<string | null>(null);
  const { error, pending, perform } = useAction();
  const focusName = useCallback((element: HTMLInputElement | null) => {
    element?.focus();
  }, []);
  const typedFolders = folders
    .map((folder) => folder.path.trim())
    .filter((folder) => folder !== '');
  const setFolderPath = (key: number, path: string) => {
    setFolders(folders.map((folder) => (folder.key === key ? { key, path } : folder)));
    setMissing(null);
  };
  const problem = missing ?? error;
  return (
    <form
      className={`${className} space-form`}
      aria-label="New space"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const found = problemOf(name, typedFolders);
        setMissing(found);
        if (found !== null || pending) return;
        perform(async () => {
          onCreated(await createSpace(name.trim(), typedFolders));
        });
      }}
    >
      <label className="space-form-field">
        <span>Name</span>
        <input
          ref={focusName}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setMissing(null);
          }}
        />
      </label>
      <fieldset className="space-form-folders">
        <legend>Folders</legend>
        {folders.map((folder, index) => (
          <div key={folder.key} className="space-form-folder">
            <div className="space-form-folder-row">
              <input
                aria-label={`Folder ${String(index + 1)}`}
                placeholder={folderPlaceholder}
                spellCheck={false}
                value={folder.path}
                onChange={(event) => {
                  setFolderPath(folder.key, event.target.value);
                }}
              />
              {folders.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove folder ${String(index + 1)}`}
                  onClick={() => {
                    setFolders(folders.filter((other) => other.key !== folder.key));
                  }}
                >
                  ×
                </button>
              )}
            </div>
            <FolderCreationNote path={folder.path} />
          </div>
        ))}
        <button
          type="button"
          onClick={() => {
            setFolders([...folders, { key: nextKey.current, path: '' }]);
            nextKey.current += 1;
          }}
        >
          Add another folder
        </button>
      </fieldset>
      {problem !== null && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
      <div className="space-form-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={pending}>
          Create space
        </button>
      </div>
    </form>
  );
}
