import type { LaunchProfileView } from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import {
  createLaunchProfile,
  deleteLaunchProfile,
  getLaunchProfiles,
  type LaunchProfileList,
  saveLaunchProfile,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';
import {
  draftOfProfile,
  emptyProfileDraft,
  looksSecret,
  type ProfileDraft,
  profileRequestOf,
  type VariableDraft,
} from '../workbench/launch-profiles.ts';

export const wrapperNote =
  'The board runs this command instead of claude and adds its own arguments after the profile’s, so a wrapper script must end with exec claude "$@".';

export const argumentsNote =
  'Arguments are shown here as typed, so keep secrets in environment variables.';

export const noProfilesNote = 'No profiles yet. Sessions start with plain claude (Default).';

type Editing = { readonly kind: 'new' } | { readonly kind: 'edit'; readonly profileId: number };

function sessionCountText(count: number): string {
  return count === 1 ? '1 session' : `${String(count)} sessions`;
}

function deleteQuestion(profile: LaunchProfileView): string {
  if (profile.sessionCount === 0) return `Delete ${profile.name}?`;
  const sessions =
    profile.sessionCount === 1 ? 'Its session' : `Its ${String(profile.sessionCount)} sessions`;
  return `Delete ${profile.name}? ${sessions} will start with Default from then on.`;
}

function VariableRow({
  variable,
  onChange,
  onRemove,
}: {
  readonly variable: VariableDraft;
  readonly onChange: (variable: VariableDraft) => void;
  readonly onRemove: () => void;
}) {
  const label = variable.name.trim() === '' ? 'variable' : variable.name.trim();
  return (
    <li className="launch-profile-variable">
      <input
        aria-label="Variable name"
        value={variable.name}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="NAME"
        onChange={(event) => {
          onChange({ ...variable, name: event.target.value });
        }}
      />
      <input
        aria-label={`Value of ${label}`}
        type={looksSecret(variable.name) ? 'password' : 'text'}
        autoComplete="off"
        value={variable.value}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={variable.hidden ? 'Saved, hidden. Type to replace' : 'value'}
        onChange={(event) => {
          onChange({ ...variable, value: event.target.value });
        }}
      />
      <button type="button" aria-label={`Remove ${label}`} onClick={onRemove}>
        Remove
      </button>
    </li>
  );
}

function ProfileEditor({
  initial,
  pending,
  error,
  onSave,
  onCancel,
}: {
  readonly initial: ProfileDraft;
  readonly pending: boolean;
  readonly error: string | null;
  readonly onSave: (draft: ProfileDraft) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [rowKeys, setRowKeys] = useState(() => initial.variables.map((_, index) => index));
  const [nextRowKey, setNextRowKey] = useState(initial.variables.length);
  const noteId = useId();
  const argumentsNoteId = useId();
  const change = (fields: Partial<ProfileDraft>) => {
    setDraft({ ...draft, ...fields });
  };
  const changeVariable = (index: number, variable: VariableDraft) => {
    change({ variables: draft.variables.map((other, at) => (at === index ? variable : other)) });
  };
  return (
    <form
      className="launch-profile-form"
      aria-label="Launch profile"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) onSave(draft);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
    >
      <label className="proxy-field">
        Name
        <input
          value={draft.name}
          onChange={(event) => {
            change({ name: event.target.value });
          }}
        />
      </label>
      <label className="proxy-field">
        Command
        <input
          value={draft.command}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="claude-work or /home/you/bin/claude-work"
          aria-describedby={noteId}
          onChange={(event) => {
            change({ command: event.target.value });
          }}
        />
      </label>
      <p id={noteId} className="setting-note">
        {wrapperNote}
      </p>
      <label className="proxy-field">
        Arguments, one per line
        <textarea
          className="launch-profile-arguments"
          rows={3}
          value={draft.argumentsText}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="--channels"
          aria-describedby={argumentsNoteId}
          onChange={(event) => {
            change({ argumentsText: event.target.value });
          }}
        />
      </label>
      <p id={argumentsNoteId} className="setting-note">
        {argumentsNote}
      </p>
      <fieldset className="launch-profile-environment">
        <legend>Environment</legend>
        {draft.variables.length > 0 && (
          <ul className="launch-profile-variables">
            {draft.variables.map((variable, index) => (
              <VariableRow
                key={rowKeys[index] ?? -1 - index}
                variable={variable}
                onChange={(changed) => {
                  changeVariable(index, changed);
                }}
                onRemove={() => {
                  change({ variables: draft.variables.filter((_, at) => at !== index) });
                  setRowKeys(rowKeys.filter((_, at) => at !== index));
                }}
              />
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => {
            change({ variables: [...draft.variables, { name: '', value: '', hidden: false }] });
            setRowKeys([...rowKeys, nextRowKey]);
            setNextRowKey(nextRowKey + 1);
          }}
        >
          Add variable
        </button>
      </fieldset>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="proxy-actions">
        <button type="submit" disabled={pending}>
          Save profile
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ProfileRow({
  profile,
  onEdit,
  onDeleted,
}: {
  readonly profile: LaunchProfileView;
  readonly onEdit: () => void;
  readonly onDeleted: (list: LaunchProfileList) => void;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { error, pending, perform } = useAction();
  return (
    <li className="launch-profile" aria-label={profile.name}>
      <div className="launch-profile-summary">
        <span className="launch-profile-name">{profile.name}</span>
        <code className="launch-profile-command">{profile.command}</code>
        {profile.sessionCount > 0 && (
          <span className="setting-note">{`used by ${sessionCountText(profile.sessionCount)}`}</span>
        )}
      </div>
      {confirmingDelete ? (
        <div className="launch-profile-delete">
          <span>{deleteQuestion(profile)}</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              perform(async () => {
                onDeleted(await deleteLaunchProfile(profile.id));
              });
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
        <div className="launch-profile-actions">
          <button type="button" aria-label={`Edit ${profile.name}`} onClick={onEdit}>
            Edit
          </button>
          <button
            type="button"
            aria-label={`Delete ${profile.name}`}
            onClick={() => {
              setConfirmingDelete(true);
            }}
          >
            Delete
          </button>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  );
}

export function LaunchProfilesSetting() {
  const [profiles, setProfiles] = useState<readonly LaunchProfileView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const save = useAction();
  useEffect(() => {
    let current = true;
    getLaunchProfiles()
      .then((list) => {
        if (current) setProfiles(list.profiles);
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(messageOf(cause));
      });
    return () => {
      current = false;
    };
  }, []);
  if (loadError !== null) {
    return (
      <p role="alert" className="error">
        {loadError}
      </p>
    );
  }
  if (profiles === null) return <p className="setting-note">Loading…</p>;
  const edited =
    editing?.kind === 'edit' ? profiles.find((profile) => profile.id === editing.profileId) : null;
  const stopEditing = () => {
    save.clearError();
    setEditing(null);
  };
  const store = (draft: ProfileDraft) => {
    save.perform(async () => {
      const request = profileRequestOf(draft);
      const list =
        edited == null
          ? await createLaunchProfile(request)
          : await saveLaunchProfile(edited.id, request);
      setProfiles(list.profiles);
      setEditing(null);
    });
  };
  return (
    <div className="launch-profiles">
      {profiles.length === 0 ? (
        <p className="setting-note">{noProfilesNote}</p>
      ) : (
        <ul className="launch-profile-list">
          {profiles.map((profile) => (
            <ProfileRow
              key={profile.id}
              profile={profile}
              onEdit={() => {
                save.clearError();
                setEditing({ kind: 'edit', profileId: profile.id });
              }}
              onDeleted={(list) => {
                setProfiles(list.profiles);
                if (editing?.kind === 'edit' && editing.profileId === profile.id) setEditing(null);
              }}
            />
          ))}
        </ul>
      )}
      {editing === null ? (
        <button
          type="button"
          onClick={() => {
            setEditing({ kind: 'new' });
          }}
        >
          Add profile
        </button>
      ) : (
        <ProfileEditor
          key={editing.kind === 'edit' ? editing.profileId : 'new'}
          initial={edited == null ? emptyProfileDraft : draftOfProfile(edited)}
          pending={save.pending}
          error={save.error}
          onSave={store}
          onCancel={stopEditing}
        />
      )}
    </div>
  );
}
