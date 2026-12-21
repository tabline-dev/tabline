import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDesktopFiles, type DesktopSystem } from '../src/desktop-files.ts';
import { tempFolder } from './temp-folder.ts';

function fakeDesktop(
  platform: NodeJS.Platform,
  programs: Readonly<Record<string, string>>,
  variables: NodeJS.ProcessEnv = {},
) {
  const folder = tempFolder('tabline-desktop-');
  const opened = join(folder, 'opened');
  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(join(folder, name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(folder, name), 0o755);
  }
  const system: DesktopSystem = {
    platform,
    env: { PATH: folder, OPENED: opened, ...variables },
    settleMs: 2000,
  };
  return {
    system,
    files: createDesktopFiles(system),
    openedPath: () => (existsSync(opened) ? readFileSync(opened, 'utf8') : null),
  };
}

function savedFile(name: string, mode = 0o644): string {
  const path = join(tempFolder('tabline-desktop-file-'), name);
  writeFileSync(path, 'content');
  chmodSync(path, mode);
  return path;
}

const notesTarget = 'printf %s "$1" > "$OPENED"';
const withScreen = { DISPLAY: ':1' };

describe('opening a file in its own program', () => {
  it('hands the path, spaces and quotes included, to xdg-open on Linux', async () => {
    const { files, openedPath } = fakeDesktop('linux', { 'xdg-open': notesTarget }, withScreen);
    const path = savedFile('my "first" $report.html');
    expect(files.available).toBe(true);
    expect(await files.open(path)).toBe('opened');
    expect(openedPath()).toBe(path);
  });

  it('uses open on a Mac without a display variable', async () => {
    const { files, openedPath } = fakeDesktop('darwin', { open: notesTarget });
    const path = savedFile('report.html');
    expect(await files.open(path)).toBe('opened');
    expect(openedPath()).toBe(path);
  });

  it('gives Explorer the Windows path under WSL and ignores its exit code, which is always 1', async () => {
    const { files, openedPath } = fakeDesktop(
      'linux',
      { 'explorer.exe': `${notesTarget}; exit 1`, wslpath: 'printf "WIN:%s\\n" "$2"' },
      { WSL_DISTRO_NAME: 'Ubuntu' },
    );
    const path = savedFile('report.html');
    expect(await files.open(path)).toBe('opened');
    expect(openedPath()).toBe(`WIN:${path}`);
  });

  it('is not available without a screen or without the program that opens files', () => {
    expect(fakeDesktop('linux', { 'xdg-open': notesTarget }).files.available).toBe(false);
    expect(fakeDesktop('linux', {}, withScreen).files.available).toBe(false);
  });

  it('says it failed when the system has no program for the file', async () => {
    const { files } = fakeDesktop('linux', { 'xdg-open': 'exit 3' }, withScreen);
    expect(await files.open(savedFile('data.unknown'))).toBe('failed');
  });

  it('does not wait for a program that keeps running', async () => {
    const { system } = fakeDesktop('linux', { 'xdg-open': 'exec /bin/sleep 2' }, withScreen);
    expect(await createDesktopFiles({ ...system, settleMs: 50 }).open(savedFile('a.html'))).toBe(
      'opened',
    );
  });

  it('never opens a file the system would run instead of show', async () => {
    const linux = fakeDesktop('linux', { 'xdg-open': notesTarget }, withScreen);
    expect(await linux.files.open(savedFile('Install.DESKTOP'))).toBe('is-a-program');
    expect(linux.openedPath()).toBeNull();
    const mac = fakeDesktop('darwin', { open: notesTarget });
    expect(await mac.files.open(savedFile('setup.command'))).toBe('is-a-program');
    expect(await mac.files.open(savedFile('tool', 0o755))).toBe('is-a-program');
    expect(mac.openedPath()).toBeNull();
    const windows = fakeDesktop(
      'linux',
      { 'explorer.exe': notesTarget, wslpath: 'echo "$2"' },
      { WSL_DISTRO_NAME: 'Ubuntu' },
    );
    expect(await windows.files.open(savedFile('build.js'))).toBe('is-a-program');
    expect(windows.openedPath()).toBeNull();
  });
});
