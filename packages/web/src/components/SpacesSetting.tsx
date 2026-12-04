import type { Space } from '@tracker/core/types';
import { useEffect, useRef, useState } from 'react';
import { deleteSpace, updateSpace } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { EditableText } from './EditableText.tsx';
import { FolderCreationNote, folderPlaceholder, SpaceForm } from './SpaceForm.tsx';

function SpaceEntry({ space }: { readonly space: Space }) {
  const { error, pending, perform } = useAction();
  const [folder, setFolder] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const onlyFolder = space.folders.length === 1;
  const changeFolders = (folders: readonly string[], afterwards: () => void = () => undefined) => {
    perform(async () => {
      await updateSpace(space.id, { folders });
      afterwards();
    });
  };
  return (
    <li className="settings-space">
      <h3 className="settings-space-name">
        <EditableText
          value={space.name}
          label={`name of space ${space.name}`}
          onSave={(name) => {
            perform(() => updateSpace(space.id, { name }));
          }}
        />
      </h3>
      <ul className="settings-space-folders" aria-label={`Folders of ${space.name}`}>
        {space.folders.map((path) => (
          <li key={path}>
            <span className="settings-project-path">{path}</span>
            <button
              type="button"
              aria-label={`Remove ${path} from ${space.name}`}
              title={onlyFolder ? 'A space needs at least one folder' : undefined}
              disabled={onlyFolder || pending}
              onClick={() => {
                changeFolders(space.folders.filter((other) => other !== path));
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form
        className="settings-space-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (folder.trim() === '' || pending) return;
          changeFolders([...space.folders, folder.trim()], () => {
            setFolder('');
          });
        }}
      >
        <input
          aria-label={`Add a folder to ${space.name}`}
          placeholder={folderPlaceholder}
          spellCheck={false}
          value={folder}
          onChange={(event) => {
            setFolder(event.target.value);
          }}
        />
        <button type="submit" disabled={pending}>
          Add folder
        </button>
      </form>
      <FolderCreationNote path={folder} />
      {confirmingDelete ? (
        <div className="settings-space-delete">
          <span>{`Delete ${space.name}? Its cards and sessions stay.`}</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              perform(() => deleteSpace(space.id));
            }}
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmingDelete(false);
            }}
          >
            Keep
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setConfirmingDelete(true);
          }}
        >
          Delete space
        </button>
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  );
}

export function SpacesSetting({ spaces }: { readonly spaces: readonly Space[] | null }) {
  const [creating, setCreating] = useState(false);
  const newButton = useRef<HTMLButtonElement>(null);
  const newButtonWantsFocus = useRef(false);
  useEffect(() => {
    if (creating || !newButtonWantsFocus.current) return;
    newButtonWantsFocus.current = false;
    newButton.current?.focus();
  }, [creating]);
  const stopCreating = () => {
    newButtonWantsFocus.current = true;
    setCreating(false);
  };
  return (
    <>
      <p className="muted">
        A space groups the cards and sessions of its folders and of every folder inside them.
      </p>
      {spaces !== null && spaces.length > 0 ? (
        <ul className="settings-spaces">
          {spaces.map((space) => (
            <SpaceEntry key={space.id} space={space} />
          ))}
        </ul>
      ) : (
        <p className="muted">{spaces === null ? 'Loading…' : 'No spaces yet.'}</p>
      )}
      {creating ? (
        <SpaceForm
          className="settings-space-form"
          onCreated={stopCreating}
          onCancel={stopCreating}
        />
      ) : (
        <button
          ref={newButton}
          type="button"
          onClick={() => {
            setCreating(true);
          }}
        >
          New space
        </button>
      )}
    </>
  );
}
