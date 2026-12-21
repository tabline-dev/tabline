import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { listCardSummaries } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import {
  SpaceFolderInvalid,
  SpaceNameMissing,
  SpaceNameTaken,
  SpaceNeedsFolder,
  SpaceNotFound,
} from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import { attachSessionToCard, listLiveSessions, recordSession } from '../src/sessions.ts';
import {
  checkSpaceFolder,
  createSpace,
  deleteSpace,
  findSpaceByName,
  getSpace,
  listSpaces,
  pathIsInSpace,
  pathIsInsideFolder,
  realPathOf,
  resolveSpaceFolders,
  updateSpace,
} from '../src/spaces.ts';
import { tempDatabase } from './temp-database.ts';

function tempFolder(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-space-')));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function cardIn(db: ReturnType<typeof tempDatabase>, path: string, title: string): number {
  return createCard(db, { projectId: ensureProject(db, path).id, title, createdBy: 'user' }).id;
}

function liveSessionIn(db: ReturnType<typeof tempDatabase>, path: string, id: string): void {
  recordSession(db, {
    id,
    projectId: ensureProject(db, path).id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
}

describe('pathIsInsideFolder', () => {
  it('counts the folder itself as inside', () => {
    expect(pathIsInsideFolder('/a/b', '/a/b')).toBe(true);
  });

  it('counts a folder below it as inside', () => {
    expect(pathIsInsideFolder('/a/b/c/d', '/a/b')).toBe(true);
  });

  it('does not count a sibling that only shares the start of its name', () => {
    expect(pathIsInsideFolder('/a/bc', '/a/b')).toBe(false);
  });

  it('does not count the parent folder', () => {
    expect(pathIsInsideFolder('/a', '/a/b')).toBe(false);
  });

  it('counts every folder as inside the root folder', () => {
    expect(pathIsInsideFolder('/a/b', '/')).toBe(true);
  });

  it('puts a path in a space when any of its folders holds it', () => {
    const space = { id: 1, name: 'Work', folders: ['/x', '/a/b'], createdAt: '' };
    expect(pathIsInSpace('/a/b/c', space)).toBe(true);
    expect(pathIsInSpace('/a/bc', space)).toBe(false);
  });
});

describe('spaces', () => {
  it('creates a space with its folders in the given order', () => {
    const db = tempDatabase();
    const space = createSpace(db, { name: ' Work ', folders: ['/b', '/a', '/b'] });
    expect(space).toMatchObject({ name: 'Work', folders: ['/b', '/a'] });
    expect(getSpace(db, space.id)).toEqual(space);
    expect(findSpaceByName(db, 'Work')?.id).toBe(space.id);
  });

  it('refuses a space without a name or without folders', () => {
    const db = tempDatabase();
    expect(() => createSpace(db, { name: '  ', folders: ['/a'] })).toThrow(SpaceNameMissing);
    expect(() => createSpace(db, { name: 'Work', folders: [] })).toThrow(SpaceNeedsFolder);
    expect(listSpaces(db)).toEqual([]);
  });

  it('refuses a second space with the same name', () => {
    const db = tempDatabase();
    createSpace(db, { name: 'Work', folders: ['/a'] });
    expect(() => createSpace(db, { name: 'Work', folders: ['/b'] })).toThrow(SpaceNameTaken);
  });

  it('lists spaces by name', () => {
    const db = tempDatabase();
    createSpace(db, { name: 'Zeta', folders: ['/z'] });
    createSpace(db, { name: 'Alpha', folders: ['/a'] });
    expect(listSpaces(db).map((space) => space.name)).toEqual(['Alpha', 'Zeta']);
  });

  it('renames a space and replaces its folders', () => {
    const db = tempDatabase();
    const space = createSpace(db, { name: 'Work', folders: ['/a'] });
    expect(updateSpace(db, space.id, { name: 'Job', folders: ['/c', '/a'] })).toMatchObject({
      name: 'Job',
      folders: ['/c', '/a'],
    });
  });

  it('keeps its own name when renamed to it and refuses the name of another space', () => {
    const db = tempDatabase();
    const work = createSpace(db, { name: 'Work', folders: ['/a'] });
    createSpace(db, { name: 'Home', folders: ['/h'] });
    expect(updateSpace(db, work.id, { name: 'Work' }).name).toBe('Work');
    expect(() => updateSpace(db, work.id, { name: 'Home' })).toThrow(SpaceNameTaken);
    expect(() => updateSpace(db, work.id, { folders: [] })).toThrow(SpaceNeedsFolder);
    expect(getSpace(db, work.id).folders).toEqual(['/a']);
  });

  it('deletes a space and its folders but no cards or sessions', () => {
    const db = tempDatabase();
    const space = createSpace(db, { name: 'Work', folders: ['/work'] });
    cardIn(db, '/work/app', 'Fix login');
    liveSessionIn(db, '/work/app', 's1');
    deleteSpace(db, space.id);
    expect(listSpaces(db)).toEqual([]);
    expect(db.prepare('SELECT count(*) AS n FROM space_folder').get()?.['n']).toBe(0);
    expect(listCardSummaries(db)).toHaveLength(1);
    expect(listLiveSessions(db)).toHaveLength(1);
    expect(() => {
      deleteSpace(db, space.id);
    }).toThrow(SpaceNotFound);
  });
});

describe('listing by space', () => {
  it('lists the cards whose project folder is a folder of the space or inside one', () => {
    const db = tempDatabase();
    const space = createSpace(db, { name: 'Work', folders: ['/a/b', '/x'] });
    cardIn(db, '/a/b', 'Exact');
    cardIn(db, '/a/b/c', 'Inside');
    cardIn(db, '/a/bc', 'Sibling');
    cardIn(db, '/a', 'Parent');
    cardIn(db, '/x/y', 'Second folder');
    expect(
      listCardSummaries(db, { spaceId: space.id })
        .map((summary) => summary.card.title)
        .sort(),
    ).toEqual(['Exact', 'Inside', 'Second folder']);
  });

  it('shows a card in every space that holds its folder', () => {
    const db = tempDatabase();
    const wide = createSpace(db, { name: 'Wide', folders: ['/a'] });
    const narrow = createSpace(db, { name: 'Narrow', folders: ['/a/b'] });
    cardIn(db, '/a/b/c', 'Shared');
    cardIn(db, '/a/other', 'Only wide');
    expect(
      listCardSummaries(db, { spaceId: wide.id })
        .map((summary) => summary.card.title)
        .sort(),
    ).toEqual(['Only wide', 'Shared']);
    expect(
      listCardSummaries(db, { spaceId: narrow.id }).map((summary) => summary.card.title),
    ).toEqual(['Shared']);
  });

  it('lists the live sessions whose project folder is in the space', () => {
    const db = tempDatabase();
    const space = createSpace(db, { name: 'Work', folders: ['/a/b'] });
    liveSessionIn(db, '/a/b/c', 'inside');
    liveSessionIn(db, '/a/bc', 'sibling');
    expect(
      listLiveSessions(db, { spaceId: space.id }).map((summary) => summary.session.id),
    ).toEqual(['inside']);
    expect(listLiveSessions(db)).toHaveLength(2);
  });

  it('places a card with live sessions in two spaces by its newest session only', () => {
    const db = tempDatabase();
    const work = createSpace(db, { name: 'Work', folders: ['/work'] });
    const play = createSpace(db, { name: 'Play', folders: ['/play'] });
    const cardId = cardIn(db, '/work', 'Split card');
    liveSessionIn(db, '/work/app', 'older-in-work');
    liveSessionIn(db, '/play/app', 'newer-in-play');
    attachSessionToCard(db, 'older-in-work', cardId);
    attachSessionToCard(db, 'newer-in-play', cardId);
    const idsIn = (spaceId?: number) =>
      listLiveSessions(db, spaceId === undefined ? {} : { spaceId }).map(
        (summary) => summary.session.id,
      );
    expect(idsIn()).toEqual(['newer-in-play']);
    expect(idsIn(play.id)).toEqual(['newer-in-play']);
    expect(idsIn(work.id)).toEqual([]);
  });

  it('matches a project recorded by its real path to a folder typed through a symlink', () => {
    const db = tempDatabase();
    const root = tempFolder();
    const real = join(root, 'real');
    mkdirSync(real);
    symlinkSync(real, join(root, 'link'));
    const space = createSpace(db, {
      name: 'Work',
      ...resolveSpaceFolders([join(root, 'link')], root),
    });
    cardIn(db, join(real, 'app'), 'Behind the link');
    expect(space.folders).toEqual([real]);
    expect(
      listCardSummaries(db, { spaceId: space.id }).map((summary) => summary.card.title),
    ).toEqual(['Behind the link']);
  });
});

describe('checkSpaceFolder', () => {
  it('expands ~ to the home folder and drops a trailing slash', () => {
    const home = tempFolder();
    mkdirSync(join(home, 'code'));
    expect(checkSpaceFolder('~', home)).toEqual({ path: home, exists: true });
    expect(checkSpaceFolder(' ~/code/ ', home)).toEqual({ path: join(home, 'code'), exists: true });
  });

  it('refuses a relative path and a file', () => {
    const home = tempFolder();
    writeFileSync(join(home, 'notes.txt'), '');
    expect(() => checkSpaceFolder('code', home)).toThrow(SpaceFolderInvalid);
    expect(() => checkSpaceFolder(join(home, 'notes.txt'), home)).toThrow(/is not a folder/);
  });

  it('accepts a missing folder whose nearest existing ancestor is a writable folder', () => {
    const home = tempFolder();
    expect(checkSpaceFolder('~/new/deeper', home)).toEqual({
      path: join(home, 'new', 'deeper'),
      exists: false,
    });
    expect(existsSync(join(home, 'new'))).toBe(false);
  });

  it('refuses a missing folder below a file', () => {
    const home = tempFolder();
    writeFileSync(join(home, 'notes.txt'), '');
    expect(() => checkSpaceFolder(join(home, 'notes.txt', 'inner'), home)).toThrow(
      `${join(home, 'notes.txt', 'inner')} cannot be created: ${join(home, 'notes.txt')} is not a folder`,
    );
  });

  it.skipIf(process.getuid?.() === 0)(
    'refuses a missing folder whose nearest existing ancestor is not writable',
    () => {
      const home = tempFolder();
      const locked = join(home, 'locked');
      mkdirSync(locked);
      chmodSync(locked, 0o555);
      onTestFinished(() => {
        chmodSync(locked, 0o755);
      });
      expect(() => checkSpaceFolder(join(locked, 'a', 'b'), home)).toThrow(
        `cannot be created: ${locked} is not writable by the board's user`,
      );
    },
  );

  it('plans a missing folder by the real path of its existing ancestor', () => {
    const home = tempFolder();
    mkdirSync(join(home, 'data'));
    symlinkSync(join(home, 'data'), join(home, 'work'));
    expect(checkSpaceFolder('~/work/next', home).path).toBe(join(home, 'data', 'next'));
  });

  it('stores a folder typed through a symlink by its real path', () => {
    const home = tempFolder();
    mkdirSync(join(home, 'data'));
    symlinkSync(join(home, 'data'), join(home, 'work'));
    expect(checkSpaceFolder('~/work', home).path).toBe(join(home, 'data'));
  });
});

describe('resolveSpaceFolders', () => {
  it('keeps an already stored folder that is gone and checks only the new ones', () => {
    const home = tempFolder();
    mkdirSync(join(home, 'new'));
    writeFileSync(join(home, 'notes.txt'), '');
    const gone = join(home, 'gone');
    expect(resolveSpaceFolders([gone, join(home, 'new')], home, [gone])).toEqual({
      folders: [gone, join(home, 'new')],
      foldersToCreate: [],
    });
    expect(() => resolveSpaceFolders([gone, join(home, 'notes.txt')], home, [gone])).toThrow(
      /notes.txt is not a folder/,
    );
  });

  it('lists the folders that do not exist yet as folders to create', () => {
    const home = tempFolder();
    expect(resolveSpaceFolders([home, '~/fresh'], home)).toEqual({
      folders: [home, join(home, 'fresh')],
      foldersToCreate: [join(home, 'fresh')],
    });
  });
});

describe('creating the missing folders of a space', () => {
  it('creates the missing folders when the space is created', () => {
    const db = tempDatabase();
    const home = tempFolder();
    const space = createSpace(db, { name: 'Work', ...resolveSpaceFolders(['~/a/b'], home) });
    expect(space.folders).toEqual([join(home, 'a', 'b')]);
    expect(existsSync(join(home, 'a', 'b'))).toBe(true);
  });

  it('creates no folder when the name is already taken', () => {
    const db = tempDatabase();
    const home = tempFolder();
    createSpace(db, { name: 'Work', folders: [home] });
    expect(() =>
      createSpace(db, { name: 'Work', ...resolveSpaceFolders(['~/never'], home) }),
    ).toThrow(SpaceNameTaken);
    expect(existsSync(join(home, 'never'))).toBe(false);
  });

  it('creates a missing folder added when the space is edited', () => {
    const db = tempDatabase();
    const home = tempFolder();
    const space = createSpace(db, { name: 'Work', folders: [home] });
    const resolved = resolveSpaceFolders([home, '~/added'], home, space.folders);
    expect(updateSpace(db, space.id, resolved).folders).toEqual([home, join(home, 'added')]);
    expect(existsSync(join(home, 'added'))).toBe(true);
  });
});

describe('realPathOf', () => {
  it('follows a symlink to the real folder and leaves a missing path as typed', () => {
    const root = tempFolder();
    mkdirSync(join(root, 'data'));
    symlinkSync(join(root, 'data'), join(root, 'work'));
    expect(realPathOf(join(root, 'work', '.'))).toBe(join(root, 'data'));
    expect(realPathOf(join(root, 'missing/'))).toBe(join(root, 'missing'));
  });
});
