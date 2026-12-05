import type { Project, Space } from '@tracker/core/types';
import { useEffect, useId, useRef, useState } from 'react';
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
import {
  type DictationLanguage,
  dictationLanguages,
  parseDictationLanguage,
} from '../workbench/dictation.ts';
import { defaultPaneLayout } from '../workbench/pane-layout.ts';
import {
  dictationLanguageSetting,
  paneLayoutSetting,
  scrollSpeedSetting,
  terminalLookSetting,
  textSizeSetting,
  themeSetting,
} from '../workbench/settings.ts';
import { type StoredSetting, useStoredSetting } from '../workbench/stored-setting.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { AddProjectForm } from './AddProjectForm.tsx';
import { EmptyLine, Page, Panel, Row } from './Page.tsx';
import { SessionStateLegend } from './SessionStateLegend.tsx';
import { ShortcutList } from './ShortcutList.tsx';
import { SpacesSetting } from './SpacesSetting.tsx';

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
  const hint = unavailable?.reason ?? note;
  return (
    <Row label={label} labelId={labelId} hint={hint}>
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
    </Row>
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

const dictationLanguageLabels: Readonly<Record<DictationLanguage, string>> = {
  browser: 'Same as the browser',
  'ru-RU': 'Русский',
  'en-US': 'English',
};

const dictationPrivacy =
  'Chrome and Edge send the audio to their speech service; Safari may recognise on the device.';

function DictationLanguageSetting() {
  const chosen = useStoredSetting(dictationLanguageSetting);
  const selectId = useId();
  return (
    <Row label="Dictation language" labelFor={selectId} hint={dictationPrivacy}>
      <select
        id={selectId}
        value={chosen}
        onChange={(event) => {
          dictationLanguageSetting.write(parseDictationLanguage(event.target.value));
        }}
      >
        {dictationLanguages.map((language) => (
          <option
            key={language}
            value={language}
            lang={language === 'browser' ? undefined : language}
          >
            {dictationLanguageLabels[language]}
          </option>
        ))}
      </select>
    </Row>
  );
}

export interface NotificationsToggle {
  readonly enabled: boolean;
  readonly onToggle: () => void;
  readonly unavailableReason: string | null;
}

function NotificationsSetting({ notifications }: { readonly notifications: NotificationsToggle }) {
  const toggleId = useId();
  return (
    <Row label="Desktop notifications" labelFor={toggleId} hint={notifications.unavailableReason}>
      <input
        id={toggleId}
        type="checkbox"
        className="row-checkbox"
        checked={notifications.enabled}
        disabled={notifications.unavailableReason !== null}
        onChange={notifications.onToggle}
      />
    </Row>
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
        <EmptyLine>{projects === null ? 'Loading…' : 'No projects yet.'}</EmptyLine>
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
    <Row
      label="Pane layout"
      hint={
        <span role="status">
          {resetCount > 0 && <span key={resetCount}>Pane layout reset.</span>}
        </span>
      }
    >
      <button
        type="button"
        onClick={() => {
          paneLayoutSetting.write(defaultPaneLayout);
          setResetCount((count) => count + 1);
        }}
      >
        Reset pane layout
      </button>
    </Row>
  );
}

export interface SettingsViewProps {
  readonly projects: readonly Project[] | null;
  readonly spaces: readonly Space[] | null;
  readonly notifications: NotificationsToggle;
}

export function SettingsView({ projects, spaces, notifications }: SettingsViewProps) {
  return (
    <Page title="Settings" className="settings">
      <Panel id="settings-appearance" title="Appearance">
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
        <DictationLanguageSetting />
      </Panel>
      <Panel id="settings-notifications" title="Notifications">
        <NotificationsSetting notifications={notifications} />
      </Panel>
      <Panel id="settings-spaces" title="Spaces">
        <SpacesSetting spaces={spaces} />
      </Panel>
      <Panel id="settings-projects" title="Projects">
        <ProjectsSetting projects={projects} />
      </Panel>
      <Panel id="settings-states" title="Session states">
        <SessionStateLegend />
      </Panel>
      <Panel id="settings-layout" title="Layout">
        <LayoutSetting />
      </Panel>
      <Panel id="settings-shortcuts" title="Keyboard shortcuts">
        <ShortcutList />
      </Panel>
    </Page>
  );
}
