import { describe, expect, it } from 'vitest';
import { sessionDetailsOf } from '../src/workbench/session-switcher.ts';
import { summaryOf } from './card-summaries.ts';

describe('sessionDetailsOf', () => {
  it('joins the project, the card status and the step progress', () => {
    const summary = summaryOf(1, { status: 'in_progress', doneCount: 7, itemCount: 12 });
    expect(sessionDetailsOf({ projectName: 'api', summary })).toBe(
      'api · In progress · 7/12 steps',
    );
  });

  it('leaves the steps out of a card without a plan', () => {
    const summary = summaryOf(1, { status: 'backlog' });
    expect(sessionDetailsOf({ projectName: 'web', summary })).toBe('web · Backlog');
  });

  it('counts a single step in the singular', () => {
    const summary = summaryOf(1, { status: 'done', doneCount: 1, itemCount: 1 });
    expect(sessionDetailsOf({ projectName: 'alpha', summary })).toBe('alpha · Done · 1/1 step');
  });

  it('shows only the project while the card is not loaded yet', () => {
    expect(sessionDetailsOf({ projectName: 'api', summary: null })).toBe('api');
    expect(sessionDetailsOf({ projectName: null, summary: null })).toBe('');
  });
});
