import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createSystemAccess,
  createTerminalThemeCache,
  parseColor,
  parseFontName,
  readTerminalTheme,
  type TerminalThemeSystem,
  terminalScreenColorsOf,
} from '../src/terminal-theme.ts';
import { startTestServer } from './harness.ts';
import { tempFolder } from './temp-folder.ts';
import {
  recordedDefaultProfile,
  recordedInterfaceListing,
  recordedProfileId,
  recordedProfileListing,
  recordedYaruCssExcerpt,
  recordedYaruImportCss,
  recordedYaruResourceList,
} from './terminal-theme-recorded.ts';

const home = '/home/someone';
const sleepProgram = execFileSync('sh', ['-c', 'command -v sleep'], { encoding: 'utf8' }).trim();
const profilePath = `org.gnome.Terminal.Legacy.Profile:/org/gnome/terminal/legacy/profiles:/:${recordedProfileId}/`;
const yaruResource = '/usr/share/themes/Yaru-sage-dark/gtk-3.0/gtk.gresource';
const yaruCssPath = '/com/ubuntu/themes/Yaru-sage-dark/3.0/gtk.css';

const recordedPalette = [
  '#171421',
  '#c01c28',
  '#26a269',
  '#a2734c',
  '#12488b',
  '#a347ba',
  '#2aa1b3',
  '#d0cfcc',
  '#5e5c64',
  '#f66151',
  '#33da7a',
  '#e9ad0c',
  '#2a7bde',
  '#c061cb',
  '#33c7de',
  '#ffffff',
];

interface FakeMachine {
  readonly commands: Record<string, string>;
  readonly files: Record<string, string>;
}

function recordedMachine(): FakeMachine {
  return {
    commands: {
      'gsettings get org.gnome.Terminal.ProfilesList default': recordedDefaultProfile,
      [`gsettings list-recursively ${profilePath}`]: recordedProfileListing,
      'gsettings list-recursively org.gnome.desktop.interface': recordedInterfaceListing,
      [`gresource list ${yaruResource}`]: recordedYaruResourceList,
      [`gresource extract ${yaruResource} ${yaruCssPath}`]: recordedYaruCssExcerpt,
    },
    files: { '/usr/share/themes/Yaru-sage-dark/gtk-3.0/gtk.css': recordedYaruImportCss },
  };
}

interface RecordingSystem extends TerminalThemeSystem {
  readonly calls: string[];
  readonly reads: string[];
}

function systemOf(machine: FakeMachine): RecordingSystem {
  const calls: string[] = [];
  const reads: string[] = [];
  return {
    home,
    calls,
    reads,
    run: (program, args) => {
      const command = [program, ...args].join(' ');
      calls.push(command);
      const output = machine.commands[command];
      return output === undefined
        ? Promise.reject(new Error(`no such command: ${command}`))
        : Promise.resolve(output);
    },
    readText: (path) => {
      reads.push(path);
      return Promise.resolve(machine.files[path] ?? null);
    },
  };
}

function withProfileKey(machine: FakeMachine, key: string, value: string): FakeMachine {
  return withListingKey(machine, `gsettings list-recursively ${profilePath}`, key, value);
}

function withInterfaceKey(machine: FakeMachine, key: string, value: string): FakeMachine {
  return withListingKey(
    machine,
    'gsettings list-recursively org.gnome.desktop.interface',
    key,
    value,
  );
}

function withListingKey(
  machine: FakeMachine,
  command: string,
  key: string,
  value: string,
): FakeMachine {
  const listing = machine.commands[command] ?? '';
  const line = new RegExp(`^(\\S+) ${key} .*$`, 'm');
  return {
    ...machine,
    commands: { ...machine.commands, [command]: listing.replace(line, `$1 ${key} ${value}`) },
  };
}

function withoutCommand(machine: FakeMachine, command: string): FakeMachine {
  return {
    ...machine,
    commands: Object.fromEntries(
      Object.entries(machine.commands).filter(([known]) => known !== command),
    ),
  };
}

describe('readTerminalTheme', () => {
  it('reads the default GNOME Terminal profile with the Yaru theme colours on this machine', async () => {
    expect(await readTerminalTheme(systemOf(recordedMachine()))).toEqual({
      source: 'gnome-terminal',
      foreground: '#ffffff',
      background: '#300a24',
      bold: null,
      cursor: null,
      palette: recordedPalette,
      font: { family: 'Ubuntu Sans Mono', points: 13 },
      cursorShape: 'block',
      cursorBlink: true,
    });
  });

  it('takes the profile colours when the profile does not use the theme colours', async () => {
    const machine = withProfileKey(recordedMachine(), 'use-theme-colors', 'false');
    const system = systemOf(machine);
    const theme = await readTerminalTheme(system);
    expect(theme).toMatchObject({ foreground: '#171421', background: '#ffffff' });
    expect(system.calls.some((call) => call.startsWith('gresource'))).toBe(false);
  });

  it('falls back to #300A24 on white for a Yaru theme whose terminal rule cannot be read', async () => {
    const machine = withoutCommand(
      recordedMachine(),
      `gresource extract ${yaruResource} ${yaruCssPath}`,
    );
    expect(await readTerminalTheme(systemOf(machine))).toMatchObject({
      foreground: '#ffffff',
      background: '#300a24',
    });
  });

  it('falls back to the profile colours for another theme whose terminal rule cannot be read', async () => {
    const machine = withInterfaceKey(recordedMachine(), 'gtk-theme', "'Adwaita-dark'");
    expect(await readTerminalTheme(systemOf(machine))).toMatchObject({
      foreground: '#171421',
      background: '#ffffff',
    });
  });

  it('reads the terminal rule from a plain gtk.css of a theme in ~/.themes', async () => {
    const machine = withInterfaceKey(recordedMachine(), 'gtk-theme', "'Mine'");
    const withCss = {
      ...machine,
      files: {
        [`${home}/.themes/Mine/gtk-3.0/gtk.css`]:
          'terminal-window .terminal-screen { background-color: rgb(16, 32, 48); color: #EEE; }',
      },
    };
    expect(await readTerminalTheme(systemOf(withCss))).toMatchObject({
      foreground: '#eeeeee',
      background: '#102030',
    });
  });

  it('never looks outside the themes folders for a theme name with a path in it', async () => {
    const machine = withInterfaceKey(recordedMachine(), 'gtk-theme', "'../../etc'");
    const system = systemOf(machine);
    expect(await readTerminalTheme(system)).toMatchObject({
      foreground: '#171421',
      background: '#ffffff',
    });
    expect(system.reads).toEqual([]);
    expect(system.calls.some((call) => call.startsWith('gresource'))).toBe(false);
  });

  it('uses the profile font when the profile does not use the system font', async () => {
    const machine = withProfileKey(recordedMachine(), 'use-system-font', 'false');
    expect(await readTerminalTheme(systemOf(machine))).toMatchObject({
      font: { family: 'Monospace', points: 12 },
    });
  });

  it('follows the desktop cursor blink only when the profile blink mode is system', async () => {
    const steady = withInterfaceKey(recordedMachine(), 'cursor-blink', 'false');
    expect(await readTerminalTheme(systemOf(steady))).toMatchObject({ cursorBlink: false });
    const forcedOn = withProfileKey(steady, 'cursor-blink-mode', "'on'");
    expect(await readTerminalTheme(systemOf(forcedOn))).toMatchObject({ cursorBlink: true });
    const forcedOff = withProfileKey(recordedMachine(), 'cursor-blink-mode', "'off'");
    expect(await readTerminalTheme(systemOf(forcedOff))).toMatchObject({ cursorBlink: false });
  });

  it('gives the cursor and bold colours only when the profile sets them', async () => {
    let machine = withProfileKey(recordedMachine(), 'cursor-colors-set', 'true');
    machine = withProfileKey(machine, 'cursor-background-color', "'rgb(255,0,0)'");
    machine = withProfileKey(machine, 'bold-color-same-as-fg', 'false');
    machine = withProfileKey(machine, 'bold-color', "'#00ff00'");
    expect(await readTerminalTheme(systemOf(machine))).toMatchObject({
      cursor: { foreground: '#ffffff', background: '#ff0000' },
      bold: '#00ff00',
    });
  });

  it('reads the cursor shape of the profile', async () => {
    const machine = withProfileKey(recordedMachine(), 'cursor-shape', "'ibeam'");
    expect(await readTerminalTheme(systemOf(machine))).toMatchObject({ cursorShape: 'ibeam' });
  });

  it('answers none when gsettings or the GNOME Terminal schema is missing', async () => {
    expect(await readTerminalTheme(systemOf({ commands: {}, files: {} }))).toEqual({
      source: 'none',
    });
    const noProfile = withoutCommand(
      recordedMachine(),
      `gsettings list-recursively ${profilePath}`,
    );
    expect(await readTerminalTheme(systemOf(noProfile))).toEqual({ source: 'none' });
  });

  it('never asks for a profile whose id is not a uuid', async () => {
    const machine = recordedMachine();
    const system = systemOf({
      ...machine,
      commands: {
        ...machine.commands,
        'gsettings get org.gnome.Terminal.ProfilesList default': "'x/../../evil'\n",
      },
    });
    expect(await readTerminalTheme(system)).toEqual({ source: 'none' });
    expect(system.calls).toEqual(['gsettings get org.gnome.Terminal.ProfilesList default']);
  });

  it('answers none when the profile palette or colours cannot be read', async () => {
    const badPalette = withProfileKey(recordedMachine(), 'palette', "['#000000']");
    expect(await readTerminalTheme(systemOf(badPalette))).toEqual({ source: 'none' });
    let badColours = withProfileKey(recordedMachine(), 'use-theme-colors', 'false');
    badColours = withProfileKey(badColours, 'foreground-color', "'chartreuse-ish'");
    expect(await readTerminalTheme(systemOf(badColours))).toEqual({ source: 'none' });
  });
});

describe('parseColor', () => {
  it('reads hex colours of every length GNOME writes', () => {
    expect(parseColor('#300A24')).toBe('#300a24');
    expect(parseColor('#fff')).toBe('#ffffff');
    expect(parseColor('#30a2b4c0')).toBe('#30a2b4');
    expect(parseColor('#30300a0a2424')).toBe('#300a24');
  });

  it('reads rgb() and rgba() and drops the alpha', () => {
    expect(parseColor('rgb(48, 10, 36)')).toBe('#300a24');
    expect(parseColor('rgba(255,255,255,0.55)')).toBe('#ffffff');
    expect(parseColor('rgb(100%, 0%, 50%)')).toBe('#ff0080');
  });

  it('reads colour names', () => {
    expect(parseColor('white')).toBe('#ffffff');
    expect(parseColor(' Black ')).toBe('#000000');
  });

  it('refuses what it cannot read', () => {
    expect(parseColor('@theme_bg_color')).toBeNull();
    expect(parseColor('#12345')).toBeNull();
    expect(parseColor('rgb(1, 2)')).toBeNull();
    expect(parseColor('rgb(300, 0, 0)')).toBeNull();
    expect(parseColor('')).toBeNull();
  });
});

describe('parseFontName', () => {
  it('splits a font name into family and size in points', () => {
    expect(parseFontName('Ubuntu Sans Mono 13')).toEqual({
      family: 'Ubuntu Sans Mono',
      points: 13,
    });
    expect(parseFontName('Monospace 10.5')).toEqual({ family: 'Monospace', points: 10.5 });
  });

  it('refuses a font name without a size or a family', () => {
    expect(parseFontName('Monospace')).toBeNull();
    expect(parseFontName('13')).toBeNull();
  });
});

describe('terminalScreenColorsOf', () => {
  it('reads the terminal screen rule and not its backdrop variant', () => {
    expect(terminalScreenColorsOf(recordedYaruCssExcerpt)).toEqual({
      foreground: '#ffffff',
      background: '#300a24',
    });
  });

  it('finds nothing when the rule is missing or names a colour it cannot read', () => {
    expect(terminalScreenColorsOf(recordedYaruImportCss)).toBeNull();
    expect(
      terminalScreenColorsOf(
        'terminal-window .terminal-screen { background-color: @bg; color: white; }',
      ),
    ).toBeNull();
  });

  it('takes each colour from the last terminal screen rule that sets it, as CSS does', () => {
    const css = [
      'terminal-window .terminal-screen { padding: 2px; }',
      'terminal-window .terminal-screen { background-color: #111111; color: #eeeeee; }',
      'terminal-window .terminal-screen { color: #abcdef; }',
    ].join('\n');
    expect(terminalScreenColorsOf(css)).toEqual({ foreground: '#abcdef', background: '#111111' });
  });
});

describe('createTerminalThemeCache', () => {
  it('reads the system once and again only when asked to refresh', async () => {
    const system = systemOf(recordedMachine());
    const themeOf = createTerminalThemeCache(system);
    await themeOf(false);
    const callsAfterFirstRead = system.calls.length;
    await themeOf(false);
    expect(system.calls).toHaveLength(callsAfterFirstRead);
    await themeOf(true);
    expect(system.calls).toHaveLength(callsAfterFirstRead * 2);
  });
});

describe('createSystemAccess', () => {
  it('gives up on a command that hangs for two seconds', async () => {
    const bin = tempFolder('tabline-theme-bin-');
    const hanging = join(bin, 'gsettings');
    writeFileSync(hanging, `#!/bin/sh\nexec ${sleepProgram} 30\n`);
    chmodSync(hanging, 0o755);
    const system = createSystemAccess({ PATH: bin, HOME: home });
    const started = Date.now();
    expect(await readTerminalTheme(system)).toEqual({ source: 'none' });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(1900);
    expect(elapsed).toBeLessThan(5000);
  }, 10_000);

  it('reads a command output larger than a mebibyte', async () => {
    const bin = tempFolder('tabline-theme-bin-');
    const large = join(bin, 'gresource');
    writeFileSync(large, `#!/bin/sh\nhead -c 3000000 /dev/zero | tr '\\0' a\n`);
    chmodSync(large, 0o755);
    const system = createSystemAccess({ PATH: `${bin}:/usr/bin:/bin`, HOME: home });
    expect(await system.run('gresource', ['extract', 'x', 'y'])).toHaveLength(3_000_000);
  });

  it('reads no file that is missing', async () => {
    const system = createSystemAccess({ PATH: '', HOME: home });
    expect(await system.readText('/nonexistent/gtk.css')).toBeNull();
  });
});

describe('GET /api/terminal-theme', () => {
  it('answers the system terminal theme and reads it again on refresh', async () => {
    const system = systemOf(recordedMachine());
    const server = await startTestServer({ terminalThemeSystem: system });
    const first = await server.api('GET', '/api/terminal-theme');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ source: 'gnome-terminal', background: '#300a24' });
    const callsAfterFirst = system.calls.length;
    await server.api('GET', '/api/terminal-theme');
    expect(system.calls).toHaveLength(callsAfterFirst);
    await server.api('GET', '/api/terminal-theme?refresh=1');
    expect(system.calls).toHaveLength(callsAfterFirst * 2);
  });

  it('answers none on a machine without GNOME Terminal', async () => {
    const server = await startTestServer({
      terminalThemeSystem: systemOf({ commands: {}, files: {} }),
    });
    const response = await server.api('GET', '/api/terminal-theme');
    expect(response).toEqual({ status: 200, body: { source: 'none' } });
  });
});
