import type { PlanItem, PlanList, Substep } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { stepsMatching } from '../src/workbench/step-search.ts';

const list = (id: number, name: string, position: number): PlanList => ({
  id,
  cardId: 1,
  name,
  position,
  working: position === 1,
});

const substep = (id: number, position: number, text: string, done = false): Substep => ({
  id,
  stepId: 0,
  position,
  text,
  done,
  doneAt: null,
  doneBy: null,
  addedBy: 'user',
  editedAt: null,
  editedBy: null,
  attachments: [],
});

const step = (
  id: number,
  listId: number,
  position: number,
  text: string,
  options: { readonly done?: boolean; readonly substeps?: readonly Substep[] } = {},
): PlanItem => ({
  id,
  cardId: 1,
  listId,
  position,
  text,
  done: options.done ?? false,
  doneAt: null,
  doneBy: null,
  startedAt: null,
  pausedAt: null,
  sentAt: null,
  takenAt: null,
  awaitingSend: false,
  doneUnseen: false,
  addedBy: 'user',
  editedAt: null,
  editedBy: null,
  substeps: options.substeps ?? [],
  attachments: [],
});

const lists = [list(2, 'Bugs', 2), list(1, 'Main', 1)];

const summaryOf = (results: ReturnType<typeof stepsMatching>) =>
  results.map((result) => `${result.list.name} ${result.number} ${result.text}`);

describe('stepsMatching', () => {
  it('finds nothing for an empty or blank query', () => {
    const items = [step(1, 1, 1, 'Write the parser')];
    expect(stepsMatching(lists, items, '')).toEqual([]);
    expect(stepsMatching(lists, items, '   ')).toEqual([]);
  });

  it('finds steps of every list by their text, ignoring case, in list order', () => {
    const items = [
      step(1, 2, 1, 'Parser crashes on empty input'),
      step(2, 1, 1, 'Write the PARSER'),
      step(3, 1, 2, 'Ship it'),
    ];
    expect(summaryOf(stepsMatching(lists, items, 'parser'))).toEqual([
      'Main 1 Write the PARSER',
      'Bugs 1 Parser crashes on empty input',
    ]);
  });

  it('needs every word of the query in the text, in any order', () => {
    const items = [step(1, 1, 1, 'Crash on save'), step(2, 1, 2, 'Save the draft')];
    expect(summaryOf(stepsMatching(lists, items, 'save crash'))).toEqual(['Main 1 Crash on save']);
  });

  it('finds a sub-step by its text and numbers it under its step', () => {
    const items = [
      step(1, 1, 3, 'Release', { substeps: [substep(7, 1, 'Tag'), substep(8, 2, 'Write notes')] }),
    ];
    const [found] = stepsMatching(lists, items, 'notes');
    expect(found?.number).toBe('3.2');
    expect(found?.text).toBe('Write notes');
    expect(found?.step.id).toBe(1);
    expect(found?.substep?.id).toBe(8);
  });

  it('puts steps with the number typed first, then steps whose text holds it', () => {
    const items = [
      step(1, 1, 1, 'Port 70 is busy'),
      step(2, 1, 70, 'Show questions'),
      step(3, 2, 70, 'Crash'),
      step(4, 2, 7, 'Unrelated'),
    ];
    expect(summaryOf(stepsMatching(lists, items, '70'))).toEqual([
      'Main 70 Show questions',
      'Bugs 70 Crash',
      'Main 1 Port 70 is busy',
    ]);
    expect(stepsMatching(lists, items, '70')[0]?.numberMatched).toBe(true);
    expect(stepsMatching(lists, items, '70')[2]?.numberMatched).toBe(false);
  });

  it('finds a sub-step by its full number', () => {
    const items = [step(1, 1, 4, 'Release', { substeps: [substep(7, 2, 'Tag')] })];
    expect(summaryOf(stepsMatching(lists, items, '4.2'))).toEqual(['Main 4.2 Tag']);
  });

  it('tells whether the step or sub-step found is done', () => {
    const items = [
      step(1, 1, 1, 'Fix login', { done: true, substeps: [substep(7, 1, 'Fix logout')] }),
    ];
    expect(stepsMatching(lists, items, 'fix').map((result) => result.done)).toEqual([true, false]);
  });

  it('returns at most the limit it is given', () => {
    const items = Array.from({ length: 5 }, (_, index) => step(index, 1, index + 1, 'Same text'));
    expect(stepsMatching(lists, items, 'same', 3)).toHaveLength(3);
  });

  it('skips steps of a list the card no longer has', () => {
    expect(stepsMatching(lists, [step(1, 9, 1, 'Orphan')], 'orphan')).toEqual([]);
  });
});
