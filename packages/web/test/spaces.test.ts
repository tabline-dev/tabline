import { describe, expect, it } from 'vitest';
import {
  cardsInSpace,
  chosenSpaceOf,
  pathIsInSpace,
  projectsInSpace,
  sessionsInSpace,
} from '../src/workbench/spaces.ts';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const work = { id: 1, name: 'Work', folders: ['/a/b', '/x'], createdAt: '' };
const projects = [
  { id: 1, name: 'b', path: '/a/b' },
  { id: 2, name: 'c', path: '/a/b/c' },
  { id: 3, name: 'bc', path: '/a/bc' },
];

describe('pathIsInSpace', () => {
  it('holds a folder of the space and anything inside one', () => {
    expect(pathIsInSpace('/a/b', work)).toBe(true);
    expect(pathIsInSpace('/a/b/c/', work)).toBe(true);
    expect(pathIsInSpace('/x/y', work)).toBe(true);
  });

  it('does not hold a sibling sharing the start of a folder name, nor a parent', () => {
    expect(pathIsInSpace('/a/bc', work)).toBe(false);
    expect(pathIsInSpace('/a', work)).toBe(false);
  });
});

describe('filtering by space', () => {
  it('keeps everything when no space is chosen', () => {
    const cards = [summaryOf(1, { projectId: 3 })];
    expect(cardsInSpace(cards, projects, null)).toBe(cards);
    expect(projectsInSpace(projects, null)).toEqual(projects);
  });

  it('keeps the cards and projects whose folder is in the space', () => {
    const cards = [
      summaryOf(1, { projectId: 1 }),
      summaryOf(2, { projectId: 2 }),
      summaryOf(3, { projectId: 3 }),
      summaryOf(4, { projectId: 9 }),
    ];
    expect(cardsInSpace(cards, projects, work).map((summary) => summary.card.id)).toEqual([1, 2]);
    expect(projectsInSpace(projects, work).map((project) => project.id)).toEqual([1, 2]);
  });

  it('keeps the sessions whose project folder is in the space', () => {
    const inside = sessionSummaryOf('inside', { projectPath: '/a/b/c' });
    const outside = sessionSummaryOf('outside', { projectPath: '/a/bc' });
    expect(sessionsInSpace([inside, outside], work)).toEqual([inside]);
  });

  it('finds no chosen space when the remembered one is gone', () => {
    expect(chosenSpaceOf([work], 1)).toBe(work);
    expect(chosenSpaceOf([work], 2)).toBeNull();
    expect(chosenSpaceOf(null, 1)).toBeNull();
  });
});
