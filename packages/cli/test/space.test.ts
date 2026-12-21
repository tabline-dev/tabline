import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { databasePath, listCardSummaries, openDatabase } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { createSandbox } from './sandbox.ts';

describe('tabline space', () => {
  it('says there are no spaces before any is added', () => {
    expect(createSandbox().run(['space', 'list'])).toMatchObject({
      status: 0,
      stdout: 'No spaces\n',
    });
  });

  it('adds a space with its folders and lists it', () => {
    const sandbox = createSandbox();
    const other = join(sandbox.root, 'other');
    mkdirSync(other);
    expect(sandbox.run(['space', 'add', 'Work', sandbox.project, `${other}/`])).toMatchObject({
      status: 0,
      stdout: 'Added space Work with 2 folders\n',
    });
    expect(sandbox.run(['space', 'list']).stdout).toBe(`Work\n  ${sandbox.project}\n  ${other}\n`);
  });

  it('expands ~ to the home folder', () => {
    const sandbox = createSandbox();
    const home = join(sandbox.root, 'user');
    mkdirSync(join(home, 'code'), { recursive: true });
    sandbox.run(['space', 'add', 'Code', '~/code'], { env: { HOME: home } });
    expect(sandbox.run(['space', 'list']).stdout).toBe(`Code\n  ${join(home, 'code')}\n`);
  });

  it('refuses a space without folders, with a relative folder or one below a file', () => {
    const sandbox = createSandbox();
    const notes = join(sandbox.root, 'notes.txt');
    writeFileSync(notes, '');
    expect(sandbox.run(['space', 'add', 'Work'])).toMatchObject({ status: 1 });
    expect(sandbox.run(['space', 'add', 'Work', 'relative'])).toMatchObject({
      status: 1,
      stderr: 'tabline: relative is not an absolute path\n',
    });
    expect(sandbox.run(['space', 'add', 'Work', join(notes, 'inner')])).toMatchObject({
      status: 1,
      stderr: `tabline: ${join(notes, 'inner')} cannot be created: ${notes} is not a folder\n`,
    });
    expect(sandbox.run(['space', 'list']).stdout).toBe('No spaces\n');
  });

  it('creates a missing folder of a new space', () => {
    const sandbox = createSandbox();
    const home = join(sandbox.root, 'user');
    mkdirSync(home);
    expect(
      sandbox.run(['space', 'add', 'Next', '~/next/app'], { env: { HOME: home } }),
    ).toMatchObject({ status: 0, stdout: 'Added space Next with 1 folder\n' });
    expect(existsSync(join(home, 'next', 'app'))).toBe(true);
    expect(sandbox.run(['space', 'list']).stdout).toBe(`Next\n  ${join(home, 'next', 'app')}\n`);
  });

  it('refuses a name that another space has', () => {
    const sandbox = createSandbox();
    sandbox.run(['space', 'add', 'Work', sandbox.project]);
    expect(sandbox.run(['space', 'add', 'Work', sandbox.root])).toMatchObject({
      status: 1,
      stderr: 'tabline: A space named Work already exists\n',
    });
  });

  it('removes a space by name and keeps the cards in its folders', () => {
    const sandbox = createSandbox();
    sandbox.run(['space', 'add', 'Work', sandbox.project]);
    sandbox.run(['card', 'new', 'Fix login']);
    expect(sandbox.run(['space', 'remove', 'Work'])).toMatchObject({
      status: 0,
      stdout: 'Removed space Work; its cards and sessions stay\n',
    });
    expect(sandbox.run(['space', 'list']).stdout).toBe('No spaces\n');
    const db = openDatabase(databasePath(sandbox.home));
    try {
      expect(listCardSummaries(db)).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('refuses to remove a space that does not exist', () => {
    expect(createSandbox().run(['space', 'remove', 'Nope'])).toMatchObject({
      status: 1,
      stderr: 'tabline: There is no space named Nope\n',
    });
  });
});
