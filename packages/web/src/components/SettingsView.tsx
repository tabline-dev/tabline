import type { Project, Space } from '@tracker/core/types';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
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
import { settingEntries } from '../workbench/settings-catalog.ts';
import {
  highlightedParts,
  matchingSettings,
  type SettingEntry,
  type SettingsGroup,
  settingsCategoryDescriptions,
  settingsCategoryTitles,
} from '../workbench/settings-search.ts';
import { type StoredSetting, useStoredSetting } from '../workbench/stored-setting.ts';
import { useAddressedCategory } from '../workbench/use-addressed-category.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { type SettingsCategory, settingsAddress, settingsCategories } from '../workbench/view.ts';
import { AddProjectForm } from './AddProjectForm.tsx';
import { CategoryEditor } from './CategoryEditor.tsx';
import { LineIcon } from './LineIcon.tsx';
import { EmptyLine } from './Page.tsx';
import { SessionStateLegend } from './SessionStateLegend.tsx';
import { settingsCategoryIcons } from './SettingsCategoryIcons.tsx';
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

interface SettingIds {
  readonly controlId: string;
  readonly labelId: string;
  readonly descriptionId: string;
}

function SettingNote({ children }: { readonly children: ReactNode }) {
  return <p className="setting-note">{children}</p>;
}

interface SegmentedChoiceProps<T extends string> {
  readonly name: string;
  readonly ids: SettingIds;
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
  ids,
  options,
  labels,
  setting,
  unavailable = null,
  note = null,
}: SegmentedChoiceProps<T>) {
  const stored = useStoredSetting(setting);
  const chosen = stored === unavailable?.option ? unavailable.instead : stored;
  const shownNote = unavailable?.reason ?? note;
  return (
    <>
      <div
        className="segmented"
        role="radiogroup"
        aria-labelledby={ids.labelId}
        aria-describedby={ids.descriptionId}
      >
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
      {shownNote !== null && <SettingNote>{shownNote}</SettingNote>}
    </>
  );
}

function ThemePreview({ look }: { readonly look: Exclude<Theme, 'system'> }) {
  return (
    <span className="theme-preview" data-look={look}>
      <span className="theme-preview-side">
        <span className="theme-preview-dots" />
        <span className="theme-preview-line" />
        <span className="theme-preview-line" />
        <span className="theme-preview-line" />
      </span>
      <span className="theme-preview-main">
        <span className="theme-preview-head">
          <span className="theme-preview-line" />
          <span className="theme-preview-accent" />
        </span>
        <span className="theme-preview-block" />
      </span>
    </span>
  );
}

function ThemeChoice({ ids }: { readonly ids: SettingIds }) {
  const chosen = useStoredSetting(themeSetting);
  return (
    <div
      className="theme-choice"
      role="radiogroup"
      aria-labelledby={ids.labelId}
      aria-describedby={ids.descriptionId}
    >
      {themes.map((theme) => (
        <label key={theme} className="theme-card">
          <input
            type="radio"
            className="theme-card-input"
            name="theme"
            value={theme}
            checked={theme === chosen}
            onChange={() => {
              themeSetting.write(theme);
            }}
          />
          <span className="theme-card-frame" aria-hidden="true">
            {theme === 'system' ? (
              <span className="theme-preview-split">
                <ThemePreview look="light" />
                <ThemePreview look="dark" />
              </span>
            ) : (
              <ThemePreview look={theme} />
            )}
            <svg
              className="theme-card-check"
              width="18"
              height="18"
              viewBox="0 0 18 18"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="9" />
              <path d="m5.5 9.2 2.3 2.3 4.7-4.8" />
            </svg>
          </span>
          <span className="theme-card-name">{themeLabels[theme]}</span>
        </label>
      ))}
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

function TerminalColorsSetting({ ids }: { readonly ids: SettingIds }) {
  const systemTerminalTheme = useSystemTerminalTheme();
  return (
    <SegmentedChoice
      name="terminal-colors"
      ids={ids}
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

function DictationLanguageSetting({ ids }: { readonly ids: SettingIds }) {
  const chosen = useStoredSetting(dictationLanguageSetting);
  return (
    <>
      <select
        aria-labelledby={ids.labelId}
        aria-describedby={ids.descriptionId}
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
      <SettingNote>{dictationPrivacy}</SettingNote>
    </>
  );
}

export interface NotificationsToggle {
  readonly enabled: boolean;
  readonly onToggle: () => void;
  readonly unavailableReason: string | null;
}

function NotificationsSetting({
  ids,
  notifications,
}: {
  readonly ids: SettingIds;
  readonly notifications: NotificationsToggle;
}) {
  return (
    <>
      <input
        type="checkbox"
        role="switch"
        aria-checked={notifications.enabled}
        className="switch-input"
        id={ids.controlId}
        aria-labelledby={ids.labelId}
        aria-describedby={ids.descriptionId}
        checked={notifications.enabled}
        disabled={notifications.unavailableReason !== null}
        onChange={notifications.onToggle}
      />
      {notifications.unavailableReason !== null && (
        <SettingNote>{notifications.unavailableReason}</SettingNote>
      )}
    </>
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

function LayoutSetting({ ids }: { readonly ids: SettingIds }) {
  const [resetCount, setResetCount] = useState(0);
  return (
    <>
      <button
        type="button"
        aria-describedby={ids.descriptionId}
        onClick={() => {
          paneLayoutSetting.write(defaultPaneLayout);
          setResetCount((count) => count + 1);
        }}
      >
        Reset pane layout
      </button>
      <p role="status" className="setting-note">
        {resetCount > 0 && <span key={resetCount}>Pane layout reset.</span>}
      </p>
    </>
  );
}

function Highlighted({ text, query }: { readonly text: string; readonly query: string }) {
  return (
    <>
      {highlightedParts(text, query).map((part) =>
        part.matched ? <mark key={part.start}>{part.text}</mark> : part.text,
      )}
    </>
  );
}

export interface SettingsViewProps {
  readonly projects: readonly Project[] | null;
  readonly spaces: readonly Space[] | null;
  readonly notifications: NotificationsToggle;
}

type SettingControls = Readonly<Record<string, (ids: SettingIds) => ReactNode>>;

function settingControlsOf({
  projects,
  spaces,
  notifications,
}: SettingsViewProps): SettingControls {
  return {
    theme: (ids) => <ThemeChoice ids={ids} />,
    'text-size': (ids) => (
      <SegmentedChoice
        name="text-size"
        ids={ids}
        options={textSizes}
        labels={textSizeLabels}
        setting={textSizeSetting}
      />
    ),
    'terminal-colors': (ids) => <TerminalColorsSetting ids={ids} />,
    'scroll-speed': (ids) => (
      <SegmentedChoice
        name="scroll-speed"
        ids={ids}
        options={scrollSpeeds}
        labels={scrollSpeedLabels}
        setting={scrollSpeedSetting}
      />
    ),
    'dictation-language': (ids) => <DictationLanguageSetting ids={ids} />,
    'desktop-notifications': (ids) => (
      <NotificationsSetting ids={ids} notifications={notifications} />
    ),
    spaces: () => <SpacesSetting spaces={spaces} />,
    projects: () => <ProjectsSetting projects={projects} />,
    'session-states': () => <SessionStateLegend />,
    'pane-layout': (ids) => <LayoutSetting ids={ids} />,
    shortcuts: () => <ShortcutList />,
  };
}

const labelsItsControl: ReadonlySet<string> = new Set(['desktop-notifications']);

function SettingItem({
  entry,
  query,
  control,
}: {
  readonly entry: SettingEntry;
  readonly query: string;
  readonly control: ((ids: SettingIds) => ReactNode) | undefined;
}) {
  const id = useId();
  const ids: SettingIds = {
    controlId: `${id}-control`,
    labelId: `${id}-label`,
    descriptionId: `${id}-description`,
  };
  if (entry.fillsCategory === true) {
    return (
      <div className="setting setting-filling" id={`setting-${entry.id}`}>
        <div className="setting-control">{control?.(ids)}</div>
      </div>
    );
  }
  const text = (
    <>
      <span className="setting-label" id={ids.labelId}>
        <Highlighted text={entry.label} query={query} />
      </span>
      <span className="setting-description" id={ids.descriptionId}>
        <Highlighted text={entry.description} query={query} />
      </span>
    </>
  );
  return (
    <div className="setting" id={`setting-${entry.id}`}>
      {labelsItsControl.has(entry.id) ? (
        <label className="setting-text" htmlFor={ids.controlId}>
          {text}
        </label>
      ) : (
        <div className="setting-text">{text}</div>
      )}
      <div className="setting-control">{control?.(ids)}</div>
    </div>
  );
}

function SettingsSection({
  group,
  query,
  controls,
  asPage,
}: {
  readonly group: SettingsGroup;
  readonly query: string;
  readonly controls: SettingControls;
  readonly asPage: boolean;
}) {
  const headingId = useId();
  const descriptionId = useId();
  return (
    <section
      className="settings-section"
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
    >
      <header className="category-page-head">
        <h2 id={headingId} className={asPage ? 'category-page-title' : 'category-section-title'}>
          <Highlighted text={settingsCategoryTitles[group.category]} query={query} />
        </h2>
        <p id={descriptionId} className="category-page-description">
          <Highlighted text={settingsCategoryDescriptions[group.category]} query={query} />
        </p>
      </header>
      {group.entries.map((entry) => (
        <SettingItem key={entry.id} entry={entry} query={query} control={controls[entry.id]} />
      ))}
    </section>
  );
}

function SearchIcon() {
  return (
    <LineIcon className="category-search-icon" size={16}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </LineIcon>
  );
}

export function SettingsView(props: SettingsViewProps) {
  const [category, chooseCategory] = useAddressedCategory(settingsAddress, 'appearance');
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const groups: readonly SettingsGroup[] = searching
    ? matchingSettings(settingEntries, query)
    : [{ category, entries: settingEntries.filter((entry) => entry.category === category) }];
  const controls = settingControlsOf(props);
  const select = (next: SettingsCategory) => {
    setQuery('');
    chooseCategory(next);
  };
  return (
    <CategoryEditor
      title="Settings"
      categories={settingsCategories}
      titles={settingsCategoryTitles}
      icons={settingsCategoryIcons}
      selected={category}
      matched={searching ? new Set(groups.map((group) => group.category)) : null}
      onSelect={select}
      search={
        <>
          <SearchIcon />
          <input
            type="search"
            className="category-search-input"
            aria-label="Search settings"
            placeholder="Search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || query === '') return;
              event.preventDefault();
              event.stopPropagation();
              setQuery('');
            }}
          />
        </>
      }
    >
      {groups.length === 0 ? (
        <EmptyLine>{`No settings match “${query.trim()}”.`}</EmptyLine>
      ) : (
        groups.map((group) => (
          <SettingsSection
            key={group.category}
            group={group}
            query={searching ? query : ''}
            controls={controls}
            asPage={!searching}
          />
        ))
      )}
    </CategoryEditor>
  );
}
