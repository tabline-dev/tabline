import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const commandTimeoutMs = 2000;
const commandOutputLimit = 16 * 1024 * 1024;
const profileListSchema = 'org.gnome.Terminal.ProfilesList';
const desktopInterfaceSchema = 'org.gnome.desktop.interface';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const themeNamePattern = /^[A-Za-z0-9_+-][A-Za-z0-9 ._+-]*$/;
const yaruTerminalColors: TerminalColors = { foreground: '#ffffff', background: '#300a24' };

export type SystemProgram = 'gsettings' | 'gresource';

export interface TerminalThemeSystem {
  readonly home: string;
  readonly run: (program: SystemProgram, args: readonly string[]) => Promise<string>;
  readonly readText: (path: string) => Promise<string | null>;
}

export type CursorShape = 'block' | 'ibeam' | 'underline';

export interface TerminalColors {
  readonly foreground: string;
  readonly background: string;
}

export interface FontName {
  readonly family: string;
  readonly points: number;
}

export interface GnomeTerminalTheme extends TerminalColors {
  readonly source: 'gnome-terminal';
  readonly bold: string | null;
  readonly cursor: TerminalColors | null;
  readonly palette: readonly string[];
  readonly font: FontName | null;
  readonly cursorShape: CursorShape;
  readonly cursorBlink: boolean;
}

export type TerminalTheme = GnomeTerminalTheme | { readonly source: 'none' };

const noTheme: TerminalTheme = { source: 'none' };

export function createSystemAccess(env: NodeJS.ProcessEnv): TerminalThemeSystem {
  return {
    home: env['HOME'] ?? homedir(),
    run: async (program, args) => {
      const running = execFileAsync(program, [...args], {
        encoding: 'utf8',
        env,
        timeout: commandTimeoutMs,
        maxBuffer: commandOutputLimit,
        killSignal: 'SIGKILL',
      });
      running.child.stdin?.end();
      const { stdout } = await running;
      return stdout;
    },
    readText: async (path) => {
      try {
        return await readFile(path, 'utf8');
      } catch {
        return null;
      }
    },
  };
}

export function createTerminalThemeCache(
  system: TerminalThemeSystem,
): (refresh: boolean) => Promise<TerminalTheme> {
  let reading: Promise<TerminalTheme> | null = null;
  return (refresh) => {
    if (refresh || reading === null) reading = readTerminalTheme(system);
    return reading;
  };
}

export async function readTerminalTheme(system: TerminalThemeSystem): Promise<TerminalTheme> {
  try {
    return await readGnomeTerminalTheme(system);
  } catch {
    return noTheme;
  }
}

async function readGnomeTerminalTheme(system: TerminalThemeSystem): Promise<TerminalTheme> {
  const profileId = parseGvariantString(
    await system.run('gsettings', ['get', profileListSchema, 'default']),
  );
  if (profileId === null || !uuidPattern.test(profileId)) return noTheme;
  const profile = parseSettingsListing(
    await system.run('gsettings', ['list-recursively', profileSchemaPath(profileId)]),
  );
  const desktop = parseSettingsListing(
    await system.run('gsettings', ['list-recursively', desktopInterfaceSchema]),
  );
  const palette = parsePalette(profile.get('palette'));
  const profileColors = colorsOf(profile, 'foreground-color', 'background-color');
  if (palette === null || profileColors === null) return noTheme;
  const colors =
    profile.get('use-theme-colors') === 'true'
      ? await themeTerminalColors(system, desktop, profileColors)
      : profileColors;
  return {
    source: 'gnome-terminal',
    ...colors,
    bold:
      profile.get('bold-color-same-as-fg') === 'false' ? colorSetting(profile, 'bold-color') : null,
    cursor:
      profile.get('cursor-colors-set') === 'true'
        ? colorsOf(profile, 'cursor-foreground-color', 'cursor-background-color')
        : null,
    palette,
    font: fontOf(profile, desktop),
    cursorShape: cursorShapeOf(stringSetting(profile, 'cursor-shape')),
    cursorBlink: cursorBlinkOf(profile, desktop),
  };
}

function profileSchemaPath(profileId: string): string {
  return `org.gnome.Terminal.Legacy.Profile:/org/gnome/terminal/legacy/profiles:/:${profileId}/`;
}

type Settings = ReadonlyMap<string, string>;

function parseSettingsListing(listing: string): Settings {
  const settings = new Map<string, string>();
  for (const line of listing.split('\n')) {
    const match = /^\S+ (\S+) (.*)$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) settings.set(match[1], match[2]);
  }
  return settings;
}

function parseGvariantString(raw: string | undefined): string | null {
  const match = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*$/.exec(raw ?? '');
  if (match === null) return null;
  return (match[1] ?? match[2] ?? '').replace(/\\(.)/g, '$1');
}

function parsePalette(raw: string | undefined): readonly string[] | null {
  const colors = [...(raw ?? '').matchAll(/'([^']*)'/g)].map((entry) => parseColor(entry[1] ?? ''));
  if (colors.length !== 16) return null;
  const parsed = colors.filter((color) => color !== null);
  return parsed.length === 16 ? parsed : null;
}

function stringSetting(settings: Settings, key: string): string | null {
  return parseGvariantString(settings.get(key));
}

function colorSetting(settings: Settings, key: string): string | null {
  const text = stringSetting(settings, key);
  return text === null ? null : parseColor(text);
}

function colorsOf(
  settings: Settings,
  foregroundKey: string,
  backgroundKey: string,
): TerminalColors | null {
  const foreground = colorSetting(settings, foregroundKey);
  const background = colorSetting(settings, backgroundKey);
  return foreground === null || background === null ? null : { foreground, background };
}

function fontOf(profile: Settings, desktop: Settings): FontName | null {
  const name =
    profile.get('use-system-font') === 'true'
      ? stringSetting(desktop, 'monospace-font-name')
      : stringSetting(profile, 'font');
  return name === null ? null : parseFontName(name);
}

function cursorShapeOf(shape: string | null): CursorShape {
  return shape === 'ibeam' || shape === 'underline' ? shape : 'block';
}

function cursorBlinkOf(profile: Settings, desktop: Settings): boolean {
  const mode = stringSetting(profile, 'cursor-blink-mode');
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return desktop.get('cursor-blink') !== 'false';
}

async function themeTerminalColors(
  system: TerminalThemeSystem,
  desktop: Settings,
  profileColors: TerminalColors,
): Promise<TerminalColors> {
  const themeName = stringSetting(desktop, 'gtk-theme');
  if (themeName === null || !themeNamePattern.test(themeName)) return profileColors;
  const fromTheme = await readThemeTerminalColors(system, themeName);
  if (fromTheme !== null) return fromTheme;
  return themeName.startsWith('Yaru') ? yaruTerminalColors : profileColors;
}

async function readThemeTerminalColors(
  system: TerminalThemeSystem,
  themeName: string,
): Promise<TerminalColors | null> {
  const themeFolders = [
    join(system.home, '.themes', themeName),
    join(system.home, '.local', 'share', 'themes', themeName),
    join('/usr/share/themes', themeName),
  ];
  for (const folder of themeFolders) {
    const plainCss = await system.readText(join(folder, 'gtk-3.0', 'gtk.css'));
    const fromPlainCss = plainCss === null ? null : terminalScreenColorsOf(plainCss);
    if (fromPlainCss !== null) return fromPlainCss;
    const bundledCss = await readBundledCss(system, join(folder, 'gtk-3.0', 'gtk.gresource'));
    const fromBundle = bundledCss === null ? null : terminalScreenColorsOf(bundledCss);
    if (fromBundle !== null) return fromBundle;
  }
  return null;
}

async function readBundledCss(
  system: TerminalThemeSystem,
  resourceFile: string,
): Promise<string | null> {
  try {
    const resources = (await system.run('gresource', ['list', resourceFile])).split('\n');
    const cssPath = resources.find((resource) => resource.endsWith('/gtk.css'));
    if (cssPath === undefined) return null;
    return await system.run('gresource', ['extract', resourceFile, cssPath]);
  } catch {
    return null;
  }
}

export function terminalScreenColorsOf(css: string): TerminalColors | null {
  const rules = css.matchAll(/terminal-window\s+\.terminal-screen\s*(?:,[^{]*)?\{([^}]*)\}/g);
  let background: string | undefined;
  let foreground: string | undefined;
  for (const [, declarations = ''] of rules) {
    background = /(?:^|[;\s])background-color\s*:\s*([^;]+)/.exec(declarations)?.[1] ?? background;
    foreground = /(?:^|[;\s])color\s*:\s*([^;]+)/.exec(declarations)?.[1] ?? foreground;
  }
  const parsedBackground = background === undefined ? null : parseColor(background);
  const parsedForeground = foreground === undefined ? null : parseColor(foreground);
  if (parsedBackground === null || parsedForeground === null) return null;
  return { foreground: parsedForeground, background: parsedBackground };
}

const namedColors: Readonly<Record<string, string>> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  lime: '#00ff00',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  aqua: '#00ffff',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  olive: '#808000',
  purple: '#800080',
  teal: '#008080',
  navy: '#000080',
  orange: '#ffa500',
};

export function parseColor(text: string): string | null {
  const color = text.trim().toLowerCase();
  return namedColors[color] ?? parseHexColor(color) ?? parseRgbColor(color);
}

function parseHexColor(color: string): string | null {
  const digits = /^#([0-9a-f]+)$/.exec(color)?.[1];
  if (digits === undefined) return null;
  if (digits.length === 3) return `#${digits.replace(/./g, '$&$&')}`;
  if (digits.length === 6) return `#${digits}`;
  if (digits.length === 8) return `#${digits.slice(0, 6)}`;
  if (digits.length === 12)
    return `#${digits.slice(0, 2)}${digits.slice(4, 6)}${digits.slice(8, 10)}`;
  return null;
}

function parseRgbColor(color: string): string | null {
  const parts = /^rgba?\(([^)]*)\)$/.exec(color)?.[1]?.split(',');
  if (parts === undefined || (parts.length !== 3 && parts.length !== 4)) return null;
  const channels = parts.slice(0, 3).map(parseChannel);
  if (channels.some((channel) => channel === null)) return null;
  return `#${channels.map((channel) => (channel ?? 0).toString(16).padStart(2, '0')).join('')}`;
}

function parseChannel(text: string): number | null {
  const match = /^\s*(\d+(?:\.\d+)?)(%?)\s*$/.exec(text);
  if (match?.[1] === undefined) return null;
  const value = Number(match[1]);
  const scaled = match[2] === '%' ? (value * 255) / 100 : value;
  return scaled > 255 ? null : Math.round(scaled);
}

export function parseFontName(name: string): FontName | null {
  const match = /^(.*\S)\s+(\d+(?:\.\d+)?)$/.exec(name.trim());
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { family: match[1], points: Number(match[2]) };
}
