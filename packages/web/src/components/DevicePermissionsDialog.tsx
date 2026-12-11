import type {
  Device,
  DevicePermissions,
  DeviceSessionReach,
  ListedDevice,
  PairingLink,
  SessionSummary,
} from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import { listSessions, saveDevicePermissions, startPairing } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { fullAccess } from '../workbench/device-access.ts';
import { sessionTitleOf } from '../workbench/session-list.ts';
import { shownPathOf } from '../workbench/session-tree.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { useNarrowScreen } from '../workbench/use-screen.ts';
import { PairingPanel, pairedWith, useNow } from './DevicePairing.tsx';
import { FolderPicker } from './FolderPicker.tsx';
import { SheetBar } from './SheetBar.tsx';
import { Switch } from './Switch.tsx';

export type DeviceDialogMode =
  | { readonly kind: 'new' }
  | { readonly kind: 'edit'; readonly device: Device };

export interface DevicePermissionsDialogProps {
  readonly mode: DeviceDialogMode;
  readonly devices: readonly Device[] | null;
  readonly userHome: string | null;
  readonly onSaved: (device: ListedDevice) => void;
  readonly onClose: () => void;
}

const deviceNameLimit = 60;
const highestSessionLimit = 100;
const limitProblem = `Leave it empty or choose a whole number from 1 to ${String(highestSessionLimit)}.`;

const limitedStart: DevicePermissions = {
  access: 'limited',
  sees: 'own',
  selectedSessionIds: [],
  canCreateSessions: true,
  allowedFolders: [],
  sessionLimit: null,
};

function sessionLimitOf(draft: string): number | null | 'invalid' {
  const trimmed = draft.trim();
  if (trimmed === '') return null;
  if (!/^\d{1,3}$/.test(trimmed)) return 'invalid';
  const limit = Number(trimmed);
  return limit >= 1 && limit <= highestSessionLimit ? limit : 'invalid';
}

function useLiveSessions(): readonly SessionSummary[] | null {
  const [sessions, setSessions] = useState<readonly SessionSummary[] | null>(null);
  useEffect(() => {
    let active = true;
    listSessions().then(
      (loaded) => {
        if (active) setSessions(loaded);
      },
      () => {
        if (active) setSessions([]);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  return sessions;
}

function AccessChoice({
  value,
  checked,
  title,
  detail,
  name,
  onChoose,
}: {
  readonly value: string;
  readonly checked: boolean;
  readonly title: string;
  readonly detail: string;
  readonly name: string;
  readonly onChoose: () => void;
}) {
  return (
    <label
      className={checked ? 'device-access-card device-access-card-chosen' : 'device-access-card'}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onChoose} />
      <span className="device-access-card-text">
        <span className="device-access-card-title">{title}</span>
        <span className="muted">{detail}</span>
      </span>
    </label>
  );
}

function SessionChecklist({
  chosen,
  userHome,
  onChange,
}: {
  readonly chosen: readonly string[];
  readonly userHome: string | null;
  readonly onChange: (chosen: readonly string[]) => void;
}) {
  const sessions = useLiveSessions();
  if (sessions === null) return <p className="muted">Loading sessions…</p>;
  const shownIds = new Set(sessions.map((summary) => summary.session.id));
  const notRunning = chosen.filter((sessionId) => !shownIds.has(sessionId)).length;
  return (
    <>
      {sessions.length === 0 ? (
        <p className="muted">No session is running now.</p>
      ) : (
        <ul className="device-session-list">
          {sessions.map((summary) => {
            const { id } = summary.session;
            const checked = chosen.includes(id);
            return (
              <li key={id}>
                <label className="device-session">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      onChange(checked ? chosen.filter((other) => other !== id) : [...chosen, id]);
                    }}
                  />
                  <span className="device-session-text">
                    <span className="device-session-title">{sessionTitleOf(summary)}</span>
                    <span className="muted device-session-folder">
                      {shownPathOf(summary.session.cwd ?? summary.projectPath, userHome)}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {notRunning > 0 && (
        <p className="muted">
          {`${String(notRunning)} chosen ${notRunning === 1 ? 'session is' : 'sessions are'} not running now and stay chosen.`}
        </p>
      )}
    </>
  );
}

function FolderList({
  folders,
  userHome,
  onChange,
}: {
  readonly folders: readonly string[];
  readonly userHome: string | null;
  readonly onChange: (folders: readonly string[]) => void;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      {folders.length === 0 ? (
        <p className="muted">
          Any folder on this computer. Add folders to keep new sessions inside them.
        </p>
      ) : (
        <ul className="device-folder-list">
          {folders.map((folder) => (
            <li key={folder} className="device-folder">
              <span className="device-folder-path" title={folder}>
                {shownPathOf(folder, userHome)}
              </span>
              <button
                type="button"
                aria-label={`Remove ${folder}`}
                onClick={() => {
                  onChange(folders.filter((other) => other !== folder));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="device-folder-add"
        onClick={() => {
          setPicking(true);
        }}
      >
        Add folder
      </button>
      {picking && (
        <FolderPicker
          initialPath={folders.at(-1) ?? userHome ?? '~'}
          chosenElsewhere={folders}
          onPick={(picked) => {
            if (!folders.includes(picked)) onChange([...folders, picked]);
            setPicking(false);
          }}
          onClose={() => {
            setPicking(false);
          }}
        />
      )}
    </>
  );
}

function LimitedControls({
  draft,
  limitDraft,
  limitProblemShown,
  userHome,
  onDraft,
  onLimitDraft,
}: {
  readonly draft: DevicePermissions;
  readonly limitDraft: string;
  readonly limitProblemShown: boolean;
  readonly userHome: string | null;
  readonly onDraft: (draft: DevicePermissions) => void;
  readonly onLimitDraft: (limitDraft: string) => void;
}) {
  const reachName = useId();
  const limitId = useId();
  const limitHintId = useId();
  const chooseReach = (sees: DeviceSessionReach) => {
    onDraft({ ...draft, sees });
  };
  return (
    <div className="device-limited">
      <p className="device-limited-note">
        A session terminal runs commands as you on this computer, so limits keep honest people in
        their lane; they are not a sandbox.
      </p>
      <fieldset className="device-field">
        <legend className="device-field-title">Sessions it can see</legend>
        <label className="device-radio">
          <input
            type="radio"
            name={reachName}
            checked={draft.sees === 'own'}
            onChange={() => {
              chooseReach('own');
            }}
          />
          Only the sessions it starts
        </label>
        <label className="device-radio">
          <input
            type="radio"
            name={reachName}
            checked={draft.sees === 'selected'}
            onChange={() => {
              chooseReach('selected');
            }}
          />
          Sessions I choose, and the ones it starts
        </label>
        {draft.sees === 'selected' && (
          <p className="muted">
            It works in the sessions you tick. Their cards are read-only while another of your
            sessions works on them. It starts new sessions only from New session.
          </p>
        )}
        {draft.sees === 'selected' && (
          <SessionChecklist
            chosen={draft.selectedSessionIds}
            userHome={userHome}
            onChange={(selectedSessionIds) => {
              onDraft({ ...draft, selectedSessionIds });
            }}
          />
        )}
      </fieldset>
      <div className="device-field">
        <Switch
          label="Can start sessions"
          checked={draft.canCreateSessions}
          onChange={(canCreateSessions) => {
            onDraft({ ...draft, canCreateSessions });
          }}
        />
      </div>
      {draft.canCreateSessions && (
        <>
          <fieldset className="device-field">
            <legend className="device-field-title">Allowed folders</legend>
            <FolderList
              folders={draft.allowedFolders}
              userHome={userHome}
              onChange={(allowedFolders) => {
                onDraft({ ...draft, allowedFolders });
              }}
            />
          </fieldset>
          <div className="device-field">
            <label className="device-field-title" htmlFor={limitId}>
              Sessions at a time
            </label>
            <input
              id={limitId}
              className="device-limit"
              inputMode="numeric"
              placeholder="No limit"
              value={limitDraft}
              aria-invalid={limitProblemShown}
              aria-describedby={limitHintId}
              onChange={(event) => {
                onLimitDraft(event.target.value);
              }}
            />
            <p id={limitHintId} className={limitProblemShown ? 'error' : 'muted'}>
              {limitProblemShown
                ? limitProblem
                : 'How many of its sessions may run at once. Empty means no limit.'}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export function PairingStep({
  pairing,
  devices,
  deviceId = null,
  onRenew,
  onClose,
}: {
  readonly pairing: PairingLink;
  readonly devices: readonly Device[] | null;
  readonly deviceId?: number | null;
  readonly onRenew: () => void;
  readonly onClose: () => void;
}) {
  const paired = pairedWith(pairing, devices, deviceId);
  const { now } = useNow(paired ? 60_000 : 1000);
  return (
    <div className="device-dialog-form">
      {paired ? (
        <p role="status">The device is paired with the board.</p>
      ) : (
        <PairingPanel pairing={pairing} now={now} onRenew={onRenew} />
      )}
      <div className="device-dialog-actions">
        <button type="button" className={paired ? 'button-primary' : ''} onClick={onClose}>
          {paired ? 'Done' : 'Close'}
        </button>
      </div>
    </div>
  );
}

export function DevicePermissionsDialog({
  mode,
  devices,
  userHome,
  onSaved,
  onClose,
}: DevicePermissionsDialogProps) {
  const { dialogProps } = useModalPicker(onClose);
  const closable = useNarrowScreen();
  const accessName = useId();
  const nameId = useId();
  const editing = mode.kind === 'edit' ? mode.device : null;
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<DevicePermissions>(editing?.permissions ?? fullAccess);
  const [limitDraft, setLimitDraft] = useState(
    editing?.permissions.sessionLimit == null ? '' : String(editing.permissions.sessionLimit),
  );
  const [limitTouched, setLimitTouched] = useState(false);
  const [pairing, setPairing] = useState<PairingLink | null>(null);
  const { error, pending, perform } = useAction();
  const title = editing === null ? 'New device' : `Permissions of ${editing.name}`;
  const sessionLimit = sessionLimitOf(limitDraft);
  const limited = draft.access === 'limited';
  const limitBlocks = limited && draft.canCreateSessions && sessionLimit === 'invalid';
  const permissions: DevicePermissions =
    !limited || sessionLimit === 'invalid' ? draft : { ...draft, sessionLimit };
  const requestPairing = () => {
    perform(async () => {
      setPairing(await startPairing({ name: name.trim(), permissions }));
    });
  };
  const submit = () => {
    setLimitTouched(true);
    if (limitBlocks) return;
    if (editing === null) {
      requestPairing();
      return;
    }
    perform(async () => {
      onSaved(await saveDevicePermissions(editing.id, permissions));
    });
  };
  return (
    <dialog {...dialogProps} className="picker device-dialog" aria-label={title}>
      {closable && <SheetBar title={title} onClose={onClose} />}
      <div className="picker-body">
        {!closable && <h2 className="device-dialog-title">{title}</h2>}
        {pairing !== null ? (
          <PairingStep
            pairing={pairing}
            devices={devices}
            onRenew={requestPairing}
            onClose={onClose}
          />
        ) : (
          <form
            className="device-dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {editing === null && (
              <div className="device-field">
                <label className="device-field-title" htmlFor={nameId}>
                  Device name (optional)
                </label>
                <input
                  id={nameId}
                  value={name}
                  maxLength={deviceNameLimit}
                  placeholder="The device names itself when left empty"
                  onChange={(event) => {
                    setName(event.target.value);
                  }}
                />
              </div>
            )}
            <fieldset className="device-field device-access-choice">
              <legend className="device-field-title">Access</legend>
              <AccessChoice
                name={accessName}
                value="full"
                checked={!limited}
                title="Full access"
                detail="Everything on this board"
                onChoose={() => {
                  setDraft({ ...draft, access: 'full' });
                }}
              />
              <AccessChoice
                name={accessName}
                value="limited"
                checked={limited}
                title="Limited"
                detail="Only the sessions you allow"
                onChoose={() => {
                  setDraft({
                    ...(draft.access === 'full' ? limitedStart : draft),
                    access: 'limited',
                  });
                }}
              />
            </fieldset>
            {limited && (
              <LimitedControls
                draft={draft}
                limitDraft={limitDraft}
                limitProblemShown={limitTouched && sessionLimit === 'invalid'}
                userHome={userHome}
                onDraft={setDraft}
                onLimitDraft={(next) => {
                  setLimitDraft(next);
                  setLimitTouched(true);
                }}
              />
            )}
            {error !== null && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="device-dialog-actions">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="button-primary" disabled={pending || limitBlocks}>
                {editing === null ? 'Continue to pairing' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
