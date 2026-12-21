import type { Space } from '@tracker/core/types';
import { type ReactNode, useId, useState } from 'react';
import { useScreenReport } from '../api/use-screen-report.ts';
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
import { useDevicePermissions } from '../workbench/device-access.ts';
import { type DictationLanguage, dictationLanguages } from '../workbench/dictation.ts';
import { resetPageLayouts } from '../workbench/page-layouts.ts';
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
  settingsCategoryBadges,
  settingsCategoryDescriptions,
  settingsCategoryTitles,
} from '../workbench/settings-search.ts';
import { type StoredSetting, useStoredSetting } from '../workbench/stored-setting.ts';
import { useAddressedCategory } from '../workbench/use-addressed-category.ts';
import { useSystemTerminalTheme } from '../workbench/use-system-terminal-theme.ts';
import { type SettingsCategory, settingsAddress, settingsCategories } from '../workbench/view.ts';
import { CategoryEditor } from './CategoryEditor.tsx';
import { type ChoiceCardShape, ChoiceCards } from './ChoiceCards.tsx';
import { LaunchProfilesSetting } from './LaunchProfilesSetting.tsx';
import { EmptyLine } from './Page.tsx';
import { ProxySetting } from './ProxySetting.tsx';
import { SessionStateLegend } from './SessionStateLegend.tsx';
import {
  DictationPreview,
  ScrollSpeedPreview,
  TerminalPreview,
  TextSizePreview,
  ThemePreview,
  unknownTerminalColors,
  xtermDefaultColors,
} from './SettingPreviews.tsx';
import { settingsCategoryIcons } from './SettingsCategoryIcons.tsx';
import { ShortcutList } from './ShortcutList.tsx';
import { SidePanelFilter } from './SidePanel.tsx';
import { SpacesSetting } from './SpacesSetting.tsx';
import { StatisticsSetting } from './Statistics.tsx';
import { TourSetting } from './Tour.tsx';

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
  tracker: 'Tabline',
};

interface SettingIds {
  readonly labelId: string;
  readonly descriptionId: string;
}

function SettingNote({ children }: { readonly children: ReactNode }) {
  return <p className="setting-note">{children}</p>;
}

interface UnavailableOption<T extends string> {
  readonly option: T;
  readonly instead: T;
  readonly reason: string;
}

interface CardChoiceProps<T extends string> {
  readonly name: string;
  readonly ids: SettingIds;
  readonly shape: ChoiceCardShape;
  readonly options: readonly T[];
  readonly labels: Readonly<Record<T, string>>;
  readonly setting: StoredSetting<T>;
  readonly previewOf: (option: T) => ReactNode;
  readonly languageOf?: (option: T) => string | undefined;
  readonly unavailable?: UnavailableOption<T> | null;
  readonly note?: string | null;
}

function CardChoice<T extends string>({
  name,
  ids,
  shape,
  options,
  labels,
  setting,
  previewOf,
  languageOf,
  unavailable = null,
  note = null,
}: CardChoiceProps<T>) {
  const stored = useStoredSetting(setting);
  const chosen = stored === unavailable?.option ? unavailable.instead : stored;
  const shownNote = unavailable?.reason ?? note;
  return (
    <>
      <ChoiceCards
        name={name}
        labelledBy={ids.labelId}
        describedBy={ids.descriptionId}
        shape={shape}
        options={options}
        labels={labels}
        chosen={chosen}
        unavailable={unavailable?.option ?? null}
        previewOf={previewOf}
        onChoose={(option) => {
          setting.write(option);
        }}
        {...(languageOf === undefined ? {} : { languageOf })}
      />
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
  const systemColors =
    systemTerminalTheme.status === 'ready' && systemTerminalTheme.theme.source !== 'none'
      ? {
          background: systemTerminalTheme.theme.background,
          foreground: systemTerminalTheme.theme.foreground,
          palette: systemTerminalTheme.theme.palette.slice(1, 7),
        }
      : unknownTerminalColors;
  return (
    <CardChoice
      name="terminal-colors"
      ids={ids}
      shape="wide"
      options={terminalLooks}
      labels={terminalLookLabels}
      setting={terminalLookSetting}
      previewOf={(look) => (
        <TerminalPreview colors={look === 'system' ? systemColors : xtermDefaultColors} />
      )}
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
  return (
    <>
      <CardChoice
        name="dictation-language"
        ids={ids}
        shape="tile"
        options={dictationLanguages}
        labels={dictationLanguageLabels}
        setting={dictationLanguageSetting}
        previewOf={(language) => <DictationPreview language={language} />}
        languageOf={(language) => (language === 'browser' ? undefined : language)}
      />
      <SettingNote>{dictationPrivacy}</SettingNote>
    </>
  );
}

function PlannedNotifications() {
  return (
    <EmptyLine>
      These settings are planned. For now, on a computer, the bell in the status bar turns desktop
      notifications on and off.
    </EmptyLine>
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
          resetPageLayouts();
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
  readonly spaces: readonly Space[] | null;
  readonly onTakeTour: () => void;
}

type SettingControls = Readonly<Record<string, (ids: SettingIds) => ReactNode>>;

function settingControlsOf({ spaces, onTakeTour }: SettingsViewProps): SettingControls {
  return {
    theme: (ids) => (
      <CardChoice
        name="theme"
        ids={ids}
        shape="wide"
        options={themes}
        labels={themeLabels}
        setting={themeSetting}
        previewOf={(theme) => <ThemePreview theme={theme} />}
      />
    ),
    'text-size': (ids) => (
      <CardChoice
        name="text-size"
        ids={ids}
        shape="tile"
        options={textSizes}
        labels={textSizeLabels}
        setting={textSizeSetting}
        previewOf={(size) => <TextSizePreview size={size} />}
      />
    ),
    'terminal-colors': (ids) => <TerminalColorsSetting ids={ids} />,
    'scroll-speed': (ids) => (
      <CardChoice
        name="scroll-speed"
        ids={ids}
        shape="tile"
        options={scrollSpeeds}
        labels={scrollSpeedLabels}
        setting={scrollSpeedSetting}
        previewOf={(speed) => <ScrollSpeedPreview speed={speed} />}
      />
    ),
    'dictation-language': (ids) => <DictationLanguageSetting ids={ids} />,
    notifications: () => <PlannedNotifications />,
    proxy: () => <ProxySetting />,
    'launch-profiles': () => <LaunchProfilesSetting />,
    spaces: () => <SpacesSetting spaces={spaces} />,
    'session-states': () => <SessionStateLegend />,
    'pane-layout': (ids) => <LayoutSetting ids={ids} />,
    shortcuts: () => <ShortcutList />,
    statistics: () => <StatisticsSetting />,
    tour: () => <TourSetting onTakeTour={onTakeTour} />,
  };
}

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
      <span className="visually-hidden" id={ids.descriptionId}>
        <Highlighted text={entry.description} query={query} />
      </span>
    </>
  );
  return (
    <div className="setting" id={`setting-${entry.id}`}>
      <div className="setting-text">{text}</div>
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
  const badge = settingsCategoryBadges[group.category];
  return (
    <section
      className="settings-section"
      data-category={group.category}
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
    >
      <header className="category-page-head">
        <h2 id={headingId} className={asPage ? 'category-page-title' : 'category-section-title'}>
          <Highlighted text={settingsCategoryTitles[group.category]} query={query} />
        </h2>
        {badge !== undefined && <span className="category-badge">{badge}</span>}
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

const fullAccessCategories: ReadonlySet<SettingsCategory> = new Set([
  'launch-profiles',
  'network',
  'privacy',
]);

export function SettingsView(props: SettingsViewProps) {
  const [addressedCategory, chooseCategory] = useAddressedCategory(settingsAddress, 'appearance');
  const [query, setQuery] = useState('');
  const permissions = useDevicePermissions();
  const fullAccess = permissions === null || permissions.access === 'full';
  const shownCategories: readonly SettingsCategory[] = fullAccess
    ? settingsCategories
    : settingsCategories.filter((candidate) => !fullAccessCategories.has(candidate));
  const shownEntries = settingEntries.filter((entry) => shownCategories.includes(entry.category));
  const category = shownCategories.includes(addressedCategory) ? addressedCategory : 'appearance';
  useScreenReport(`settings ${category}`);
  const searching = query.trim() !== '';
  const groups: readonly SettingsGroup[] = searching
    ? matchingSettings(shownEntries, query)
    : [{ category, entries: shownEntries.filter((entry) => entry.category === category) }];
  const controls = settingControlsOf(props);
  const select = (next: SettingsCategory) => {
    setQuery('');
    chooseCategory(next);
  };
  return (
    <CategoryEditor
      title="Settings"
      categories={shownCategories}
      titles={settingsCategoryTitles}
      icons={settingsCategoryIcons}
      badges={settingsCategoryBadges}
      selected={category}
      matched={searching ? new Set(groups.map((group) => group.category)) : null}
      onSelect={select}
      search={
        <SidePanelFilter
          label="Search settings"
          placeholder="Search"
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || query === '') return;
            event.preventDefault();
            event.stopPropagation();
            setQuery('');
          }}
        />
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
