import type { Project, Space } from '@tracker/core/types';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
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
  settingsCategoryTitles,
} from '../workbench/settings-search.ts';
import { type StoredSetting, useStoredSetting } from '../workbench/stored-setting.ts';
import { useSettingsCategory } from '../workbench/use-settings-category.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { type SettingsCategory, settingsCategories } from '../workbench/view.ts';
import { AddProjectForm } from './AddProjectForm.tsx';
import { EmptyLine } from './Page.tsx';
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

interface SettingIds {
  readonly labelId: string;
  readonly descriptionId: string;
  readonly description: ReactNode;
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
      <label className="setting-check">
        <input
          type="checkbox"
          aria-labelledby={ids.labelId}
          aria-describedby={ids.descriptionId}
          checked={notifications.enabled}
          disabled={notifications.unavailableReason !== null}
          onChange={notifications.onToggle}
        />
        <span id={ids.descriptionId}>{ids.description}</span>
      </label>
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
    theme: (ids) => (
      <SegmentedChoice
        name="theme"
        ids={ids}
        options={themes}
        labels={themeLabels}
        setting={themeSetting}
      />
    ),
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

const describedBesideTheControl: ReadonlySet<string> = new Set(['desktop-notifications']);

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
  const description = <Highlighted text={entry.description} query={query} />;
  const ids: SettingIds = {
    labelId: `${id}-label`,
    descriptionId: `${id}-description`,
    description,
  };
  return (
    <div className="setting" id={`setting-${entry.id}`}>
      {entry.fillsCategory !== true && (
        <div className="setting-label" id={ids.labelId}>
          <Highlighted text={entry.label} query={query} />
        </div>
      )}
      {!describedBesideTheControl.has(entry.id) && (
        <p className="setting-description" id={ids.descriptionId}>
          {description}
        </p>
      )}
      <div className="setting-control">{control?.(ids)}</div>
    </div>
  );
}

function SettingsSection({
  group,
  query,
  controls,
}: {
  readonly group: SettingsGroup;
  readonly query: string;
  readonly controls: SettingControls;
}) {
  const headingId = useId();
  return (
    <section className="settings-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="settings-section-title">
        <Highlighted text={settingsCategoryTitles[group.category]} query={query} />
      </h2>
      {group.entries.map((entry) => (
        <SettingItem key={entry.id} entry={entry} query={query} control={controls[entry.id]} />
      ))}
    </section>
  );
}

const lastCategoryIndex = settingsCategories.length - 1;

function categoryIndexAfter(key: string, index: number): number | null {
  if (key === 'ArrowDown' || key === 'ArrowRight') return Math.min(index + 1, lastCategoryIndex);
  if (key === 'ArrowUp' || key === 'ArrowLeft') return Math.max(index - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return lastCategoryIndex;
  return null;
}

function CategoryTree({
  selected,
  matched,
  onSelect,
}: {
  readonly selected: SettingsCategory;
  readonly matched: ReadonlySet<SettingsCategory> | null;
  readonly onSelect: (category: SettingsCategory) => void;
}) {
  const items = useRef(new Map<SettingsCategory, HTMLDivElement>());
  useEffect(() => {
    items.current.get(selected)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  const moveFrom = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    const nextIndex = categoryIndexAfter(event.key, index);
    const next = nextIndex === null ? undefined : settingsCategories[nextIndex];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(next);
    items.current.get(next)?.focus();
  };
  return (
    <div className="settings-tree" role="tree" aria-label="Settings categories">
      {settingsCategories.map((category, index) => {
        const isSelected = category === selected;
        const classes = [
          'settings-tree-item',
          isSelected ? 'settings-tree-item-selected' : '',
          matched !== null && !matched.has(category) ? 'settings-tree-item-unmatched' : '',
        ];
        return (
          <div
            key={category}
            ref={(element) => {
              if (element === null) items.current.delete(category);
              else items.current.set(category, element);
            }}
            role="treeitem"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            className={classes.filter((name) => name !== '').join(' ')}
            onClick={() => {
              onSelect(category);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(category);
                return;
              }
              moveFrom(event, index);
            }}
          >
            {settingsCategoryTitles[category]}
          </div>
        );
      })}
    </div>
  );
}

export function SettingsView(props: SettingsViewProps) {
  const [category, chooseCategory] = useSettingsCategory();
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
    <div className="settings-editor">
      <nav className="settings-nav" aria-labelledby="settings-title">
        <h1 id="settings-title" className="settings-title">
          Settings
        </h1>
        <CategoryTree
          selected={category}
          matched={searching ? new Set(groups.map((group) => group.category)) : null}
          onSelect={select}
        />
      </nav>
      <div className="settings-main">
        <div className="settings-search">
          <input
            type="search"
            aria-label="Search settings"
            placeholder="Search settings"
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
        </div>
        <div className="settings-list">
          {groups.length === 0 ? (
            <EmptyLine>{`No settings match “${query.trim()}”.`}</EmptyLine>
          ) : (
            groups.map((group) => (
              <SettingsSection
                key={group.category}
                group={group}
                query={searching ? query : ''}
                controls={controls}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
