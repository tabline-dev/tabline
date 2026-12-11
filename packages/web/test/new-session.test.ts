import { describe, expect, it } from 'vitest';
import { defaultFolderOf, projectAtFolder } from '../src/workbench/new-session.ts';
import { summaryOf } from './card-summaries.ts';

const projects = [
  { id: 1, name: 'alpha', path: '/work/alpha' },
  { id: 2, name: 'beta', path: '/work/beta' },
];

describe('defaultFolderOf', () => {
  it('uses the first folder of the chosen space', () => {
    const cards = [summaryOf(1, { projectId: 1, lastActivityAt: '2026-12-02T10:00:00.000Z' })];
    const space = { id: 1, name: 'Work', folders: ['/work/beta', '/work'], createdAt: '' };
    expect(defaultFolderOf(projects, space, cards)).toBe('/work/beta');
  });

  it('uses the folder of the most recently active project without a filter', () => {
    const cards = [
      summaryOf(1, {
        projectId: 1,
        sessionState: 'idle',
        lastActivityAt: '2026-12-01T10:00:00.000Z',
      }),
      summaryOf(2, {
        projectId: 2,
        sessionState: 'idle',
        lastActivityAt: '2026-12-02T10:00:00.000Z',
      }),
    ];
    expect(defaultFolderOf(projects, null, cards)).toBe('/work/beta');
  });

  it('prefers the folder of the active session over the space and the latest project', () => {
    const cards = [
      summaryOf(1, {
        projectId: 1,
        sessionState: 'working',
        cwd: '/work/alpha/packages/web',
        lastActivityAt: '2026-12-01T10:00:00.000Z',
      }),
      summaryOf(2, { projectId: 2, lastActivityAt: '2026-12-02T10:00:00.000Z' }),
    ];
    const space = { id: 1, name: 'Work', folders: ['/work/beta'], createdAt: '' };
    expect(defaultFolderOf(projects, space, cards, 1)).toBe('/work/alpha/packages/web');
    expect(defaultFolderOf(projects, null, cards, 1)).toBe('/work/alpha/packages/web');
  });

  it('uses the project folder of the active card when its session has no folder yet', () => {
    const cards = [
      summaryOf(1, { projectId: 1, sessionState: null }),
      summaryOf(2, {
        projectId: 2,
        sessionState: 'idle',
        lastActivityAt: '2026-12-02T10:00:00.000Z',
      }),
    ];
    expect(defaultFolderOf(projects, null, cards, 1)).toBe('/work/alpha');
  });

  it('keeps the usual default when no tab is active or the active card is unknown', () => {
    const cards = [
      summaryOf(1, {
        projectId: 1,
        sessionState: 'idle',
        lastActivityAt: '2026-12-01T10:00:00.000Z',
      }),
      summaryOf(2, {
        projectId: 2,
        sessionState: 'idle',
        lastActivityAt: '2026-12-02T10:00:00.000Z',
      }),
    ];
    expect(defaultFolderOf(projects, null, cards, null)).toBe('/work/beta');
    expect(defaultFolderOf(projects, null, cards, 9)).toBe('/work/beta');
  });

  it('falls back to the first project, then to nothing', () => {
    expect(defaultFolderOf(projects, null, [])).toBe('/work/alpha');
    expect(defaultFolderOf([], null, [])).toBe('');
  });
});

describe('projectAtFolder', () => {
  it('finds the project of a folder, ignoring a trailing slash and spaces', () => {
    expect(projectAtFolder(projects, ' /work/beta/ ')?.id).toBe(2);
    expect(projectAtFolder(projects, '/work/gamma')).toBeNull();
  });
});
