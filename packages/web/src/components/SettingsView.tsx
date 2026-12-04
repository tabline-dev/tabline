import type { Project, Space } from '@tracker/core/types';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  type ScrollSpeed,
  scrollSpeeds,
  type TerminalLook,
  type TextSize,
  type Theme,
  terminalLooks,
  textSizes,
  themes,
} from '../workbench/appearance.ts';
import { defaultPaneLayout } from '../workbench/pane-layout.ts';
import {
  paneLayoutSetting,
  scrollSpeedSetting,
  terminalLookSetting,
  textSizeSetting,
  themeSetting,
} from '../workbench/settings.ts';
import { type StoredSetting, useStoredSetting } from '../workbench/stored-setting.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { AddProjectForm } from './AddProjectForm.tsx';
import { RemoteAccessSetting } from './RemoteAccessSetting.tsx';
import { SessionStateLegend } from './SessionStateLegend.tsx';
import { ShortcutList } from './ShortcutList.tsx';
import { SpacesSetting } from './SpacesSetting.tsx';
import { TelegramSetting } from './TelegramSetting.tsx';

const themeLabels: Readonly<Record<Theme, string>> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

const textSizeLabels: Readonly<Record<TextSize, string>> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
};

const terminalLookLabels: Readonly<Record<TerminalLook, string>> = {
  system: 'System terminal',
  tracker: 'Tracker',
};

function SettingsGroup({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  const headingId = `settings-${id}`;
  return (
    <section className="settings-group" aria-labelledby={headingId}>
      <h2 id={headingId} className="view-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface SegmentedChoiceProps<T extends string> {
  readonly name: string;
  readonly label: string;
  readonly options: readonly T[];
  readonly labels: Readonly<Record<T, string>>;
  readonly setting: StoredSetting<T>;
  readonly unavailable?: UnavailableOption<T> | null;
  readonly note?: string | null;
}

interface UnavailableOption<T extends string> {
  readonly option: T;
  readonly instead: T;
  readonly reason: string;
}

function SegmentedChoice<T extends string>({
  name,
  label,
  options,
  labels,
  setting,
  unavailable = null,
  note = null,
}: SegmentedChoiceProps<T>) {
  const stored = useStoredSetting(setting);
  const chosen = stored === unavailable?.option ? unavailable.instead : stored;
  const labelId = `${name}-label`;
  return (
    <div className="settings-row">
      <span id={labelId} className="settings-label">
        {label}
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby={labelId}>
        {options.map((option) => (
          <label key={option} className="segment">
            <input
              type="radio"
              name={name}
              value={option}
              checked={option === chosen}
              disabled={option === unavailable?.option}
              onChange={() => {
                setting.write(option);
              }}
            />
            <span>{labels[option]}</span>
          </label>
        ))}
      </div>
      {unavailable !== null && <span className="muted">{unavailable.reason}</span>}
      {unavailable === null && note !== null && <span className="muted">{note}</span>}
    </div>
  );
}

const scrollSpeedLabels: Readonly<Record<ScrollSpeed, string>> = {
  slow: 'Slow',
  normal: 'Normal',
  fast: 'Fast',
};

const noSystemTerminal: UnavailableOption<TerminalLook> = {
  option: 'system',
  instead: 'tracker',
  reason: 'No GNOME Terminal profile found',
};

const systemTerminalUnreadable = 'Could not read the system terminal profile. Trying again…';

function TerminalColorsSetting() {
  const systemTerminalTheme = useSystemTerminalTheme();
  return (
    <SegmentedChoice
      name="terminal-colors"
      label="Terminal colors"
      options={terminalLooks}
      labels={terminalLookLabels}
      setting={terminalLookSetting}
      unavailable={
        systemTerminalTheme.status === 'ready' && systemTerminalTheme.theme.source === 'none'
          ? noSystemTerminal
          : null
      }
      note={systemTerminalTheme.status === 'failed' ? systemTerminalUnreadable : null}
    />
  );
}

export interface NotificationsToggle {
  readonly enabled: boolean;
  readonly onToggle: () => void;
  readonly unavailableReason: string | null;
}

function NotificationsSetting({ notifications }: { readonly notifications: NotificationsToggle }) {
  return (
    <div className="settings-row">
      <label className="settings-check">
        <input
          type="checkbox"
          checked={notifications.enabled}
          disabled={notifications.unavailableReason !== null}
          onChange={notifications.onToggle}
        />
        Desktop notifications
      </label>
      {notifications.unavailableReason !== null && (
        <span className="muted">{notifications.unavailableReason}</span>
      )}
    </div>
  );
}

function ProjectsSetting({ projects }: { readonly projects: readonly Project[] | null }) {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const addButtonWantsFocus = useRef(false);
  useEffect(() => {
    if (adding || !addButtonWantsFocus.current) return;
    addButtonWantsFocus.current = false;
    addButton.current?.focus();
  }, [adding]);
  const stopAdding = () => {
    addButtonWantsFocus.current = true;
    setAdding(false);
  };
  return (
    <>
      {projects !== null && projects.length > 0 ? (
        <ul className="settings-projects">
          {projects.map((project) => (
            <li key={project.id}>
              <span className="settings-project-name">{project.name}</span>
              <span className="settings-project-path">{project.path}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{projects === null ? 'Loading…' : 'No projects yet.'}</p>
      )}
      {adding ? (
        <AddProjectForm
          className="settings-add-project"
          onAdded={stopAdding}
          onCancel={stopAdding}
        />
      ) : (
        <button
          ref={addButton}
          type="button"
          onClick={() => {
            setAdding(true);
          }}
        >
          Add project
        </button>
      )}
    </>
  );
}

function LayoutSetting() {
  const [resetCount, setResetCount] = useState(0);
  return (
    <div className="settings-row">
      <button
        type="button"
        onClick={() => {
          paneLayoutSetting.write(defaultPaneLayout);
          setResetCount((count) => count + 1);
        }}
      >
        Reset pane layout
      </button>
      <span role="status" className="muted">
        {resetCount > 0 && <span key={resetCount}>Pane layout reset.</span>}
      </span>
    </div>
  );
}

export interface SettingsViewProps {
  readonly projects: readonly Project[] | null;
  readonly spaces: readonly Space[] | null;
  readonly notifications: NotificationsToggle;
}

export function SettingsView({ projects, spaces, notifications }: SettingsViewProps) {
  return (
    <div className="view-page settings">
      <h1 className="view-title">Settings</h1>
      <SettingsGroup id="appearance" title="Appearance">
        <SegmentedChoice
          name="theme"
          label="Theme"
          options={themes}
          labels={themeLabels}
          setting={themeSetting}
        />
        <SegmentedChoice
          name="text-size"
          label="Text size"
          options={textSizes}
          labels={textSizeLabels}
          setting={textSizeSetting}
        />
        <TerminalColorsSetting />
        <SegmentedChoice
          name="scroll-speed"
          label="Terminal scroll speed"
          options={scrollSpeeds}
          labels={scrollSpeedLabels}
          setting={scrollSpeedSetting}
        />
      </SettingsGroup>
      <SettingsGroup id="notifications" title="Notifications">
        <NotificationsSetting notifications={notifications} />
      </SettingsGroup>
      <SettingsGroup id="telegram" title="Telegram">
        <TelegramSetting />
      </SettingsGroup>
      <SettingsGroup id="remote" title="Remote access">
        <RemoteAccessSetting />
      </SettingsGroup>
      <SettingsGroup id="spaces" title="Spaces">
        <SpacesSetting spaces={spaces} />
      </SettingsGroup>
      <SettingsGroup id="projects" title="Projects">
        <ProjectsSetting projects={projects} />
      </SettingsGroup>
      <SettingsGroup id="states" title="Session states">
        <SessionStateLegend />
      </SettingsGroup>
      <SettingsGroup id="layout" title="Layout">
        <LayoutSetting />
      </SettingsGroup>
      <SettingsGroup id="shortcuts" title="Keyboard shortcuts">
        <ShortcutList />
      </SettingsGroup>
    </div>
  );
}
