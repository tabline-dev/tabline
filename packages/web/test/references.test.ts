import { describe, expect, it } from 'vitest';
import {
  type Reference,
  referencedStepStateOf,
  referenceLabel,
  referenceSegments,
  referenceSummaryOf,
  type TextSegment,
} from '../src/workbench/references.ts';

const upTo =
  (steps: number, notes: number) =>
  ({ kind, number }: Reference) =>
    number >= 1 && number <= (kind === 'step' ? steps : notes);

const anything = upTo(1000, 1000);

function linksOf(segments: readonly TextSegment[]): string[] {
  return segments.flatMap(({ text, reference }) =>
    reference === null ? [] : [`${reference.kind} ${String(reference.number)}: ${text}`],
  );
}

function joined(segments: readonly TextSegment[]): string {
  return segments.map(({ text }) => text).join('');
}

describe('referenceSegments', () => {
  it('turns a step reference into a link that covers the word and the number', () => {
    expect(referenceSegments('Done with step 57, moving on', anything)).toEqual([
      { text: 'Done with ', reference: null },
      { text: 'step 57', reference: { kind: 'step', number: 57 } },
      { text: ', moving on', reference: null },
    ]);
  });

  it('returns the whole text as one plain segment when nothing refers to a step or a note', () => {
    expect(referenceSegments('Nothing to see here', anything)).toEqual([
      { text: 'Nothing to see here', reference: null },
    ]);
  });

  it('returns no segments for an empty text', () => {
    expect(referenceSegments('', anything)).toEqual([]);
  });

  it('keeps the text unchanged when the segments are joined back', () => {
    const text = 'See steps 26, 45 and 47, пункты 62–65 и заметку 3; card #6 stays.';
    expect(joined(referenceSegments(text, anything))).toBe(text);
  });

  it('recognises step, item, пункт and шаг in any letter case', () => {
    expect(linksOf(referenceSegments('Step 1, ITEM 2, Пункт 3, шаг 4', anything))).toEqual([
      'step 1: Step 1',
      'step 2: ITEM 2',
      'step 3: Пункт 3',
      'step 4: шаг 4',
    ]);
  });

  it('recognises the Russian words with their grammatical endings', () => {
    const text = [
      'пункта 1',
      'пункте 2',
      'пунктом 3',
      'пункту 4',
      'шага 5',
      'шаге 6',
      'шагом 7',
      'шагу 8',
      'заметке 9',
      'заметку 10',
      'заметкой 11',
      'заметки 12',
      'заметка 13',
    ].join('; ');
    expect(linksOf(referenceSegments(text, anything))).toEqual([
      'step 1: пункта 1',
      'step 2: пункте 2',
      'step 3: пунктом 3',
      'step 4: пункту 4',
      'step 5: шага 5',
      'step 6: шаге 6',
      'step 7: шагом 7',
      'step 8: шагу 8',
      'note 9: заметке 9',
      'note 10: заметку 10',
      'note 11: заметкой 11',
      'note 12: заметки 12',
      'note 13: заметка 13',
    ]);
  });

  it('turns note and заметка into note references', () => {
    expect(linksOf(referenceSegments('As note 3 says, see Заметка 2', anything))).toEqual([
      'note 3: note 3',
      'note 2: Заметка 2',
    ]);
  });

  it('makes every number in a comma and "and" list its own link', () => {
    expect(linksOf(referenceSegments('steps 26, 45 and 47', anything))).toEqual([
      'step 26: steps 26',
      'step 45: 45',
      'step 47: 47',
    ]);
  });

  it('makes every number in a Russian list with и its own link', () => {
    expect(linksOf(referenceSegments('пунктам 26, 45 и 47', anything))).toEqual([
      'step 26: пунктам 26',
      'step 45: 45',
      'step 47: 47',
    ]);
  });

  it('accepts a comma before the last "and" and a list written without spaces', () => {
    expect(linksOf(referenceSegments('items 1, 2, and 3; steps 4,5', anything))).toEqual([
      'step 1: items 1',
      'step 2: 2',
      'step 3: 3',
      'step 4: steps 4',
      'step 5: 5',
    ]);
  });

  it('recognises the plural forms of the step words', () => {
    expect(
      linksOf(
        referenceSegments('steps 1, items 2, пункты 3, пунктов 4, шаги 5, шагов 6', anything),
      ),
    ).toEqual([
      'step 1: steps 1',
      'step 2: items 2',
      'step 3: пункты 3',
      'step 4: пунктов 4',
      'step 5: шаги 5',
      'step 6: шагов 6',
    ]);
  });

  it('links both ends of a range written with a hyphen or an en dash', () => {
    expect(referenceSegments('пункты 62–65', anything)).toEqual([
      { text: 'пункты 62', reference: { kind: 'step', number: 62 } },
      { text: '–', reference: null },
      { text: '65', reference: { kind: 'step', number: 65 } },
    ]);
    expect(linksOf(referenceSegments('items 3-5', anything))).toEqual([
      'step 3: items 3',
      'step 5: 5',
    ]);
  });

  it('links ranges inside a list', () => {
    expect(linksOf(referenceSegments('steps 1-3, 7 and 9–10', anything))).toEqual([
      'step 1: steps 1',
      'step 3: 3',
      'step 7: 7',
      'step 9: 9',
      'step 10: 10',
    ]);
  });

  it('does not read a range that spans more than 50 numbers or runs backwards as a range', () => {
    expect(linksOf(referenceSegments('steps 1-51', anything))).toEqual(['step 1: steps 1']);
    expect(linksOf(referenceSegments('steps 1-50', anything))).toEqual([
      'step 1: steps 1',
      'step 50: 50',
    ]);
    expect(linksOf(referenceSegments('steps 5-3', anything))).toEqual(['step 5: steps 5']);
  });

  it('leaves a number with no such step or note on the card as plain text', () => {
    const segments = referenceSegments('step 9 and note 4, steps 2, 7 and 3', upTo(3, 3));
    expect(linksOf(segments)).toEqual(['step 2: steps 2', 'step 3: 3']);
    expect(joined(segments)).toBe('step 9 and note 4, steps 2, 7 and 3');
  });

  it('links the later numbers of a list even when the first one does not exist', () => {
    expect(linksOf(referenceSegments('steps 9, 2 and 3', upTo(3, 0)))).toEqual([
      'step 2: 2',
      'step 3: 3',
    ]);
  });

  it('never links a number after other words such as card', () => {
    expect(linksOf(referenceSegments('card #6, version 2, page 3, row 4', anything))).toEqual([]);
  });

  it('only matches whole words', () => {
    expect(
      linksOf(referenceSegments('items5, substep 3, footnote 2, steps3, подпункт 4', anything)),
    ).toEqual([]);
  });

  it('reads a number with a part as a sub-step of the step', () => {
    expect(
      referenceSegments('See step 3.2 and 4.', anything).map(({ reference }) => reference),
    ).toEqual([
      null,
      { kind: 'step', number: 3, substep: 2 },
      null,
      { kind: 'step', number: 4 },
      null,
    ]);
    expect(referenceLabel({ kind: 'step', number: 3, substep: 2, list: 'Bugs' })).toBe(
      'Go to step 3.2 of list Bugs',
    );
  });

  it('needs the number to stand on its own', () => {
    expect(
      linksOf(referenceSegments('step 3rd, item 2a, step 1.5.2, note 4_2, step x', anything)),
    ).toEqual([]);
  });

  it('accepts punctuation around the number', () => {
    expect(
      linksOf(referenceSegments('(step 3), "note 2". step 4: done; item 5!', anything)),
    ).toEqual(['step 3: step 3', 'note 2: note 2', 'step 4: step 4', 'step 5: item 5']);
  });

  it('accepts a number sign and several spaces between the word and the number', () => {
    expect(linksOf(referenceSegments('step #4 and note  2', anything))).toEqual([
      'step 4: step #4',
      'note 2: note  2',
    ]);
  });

  it('does not continue a list across a line break into unrelated numbers', () => {
    expect(linksOf(referenceSegments('step 3 and\n4 apples', anything))).toEqual([
      'step 3: step 3',
    ]);
  });

  it('reads the list a step is named in and links it with the step', () => {
    expect(referenceSegments('Work on step 3 of list Bugs of card #6', anything)).toEqual([
      { text: 'Work on ', reference: null },
      { text: 'step 3 of list Bugs', reference: { kind: 'step', number: 3, list: 'Bugs' } },
      { text: ' of card #6', reference: null },
    ]);
    expect(
      linksOf(
        referenceSegments('step 2 of list "Bug fixes" and steps 4, 5 of list Ideas', anything),
      ),
    ).toEqual(['step 2: step 2 of list "Bug fixes"', 'step 4: steps 4', 'step 5: 5 of list Ideas']);
    expect(
      referenceSegments('steps 4, 5 of list Ideas', anything).flatMap(({ reference }) =>
        reference === null ? [] : [reference.list],
      ),
    ).toEqual(['Ideas', 'Ideas']);
  });

  it('asks whether a step exists in the list it names', () => {
    const onlyInBugs = ({ number, list }: Reference) => list === 'Bugs' && number === 3;
    expect(linksOf(referenceSegments('step 3 of list Bugs, step 3', onlyInBugs))).toEqual([
      'step 3: step 3 of list Bugs',
    ]);
  });

  it('finds every reference in a longer text', () => {
    expect(
      linksOf(referenceSegments('Started step 2. Wrote note 1. Next, пункт 3 и шаг 4.', anything)),
    ).toEqual(['step 2: step 2', 'note 1: note 1', 'step 3: пункт 3', 'step 4: шаг 4']);
  });
});

describe('referenceLabel', () => {
  it('names where the link goes', () => {
    expect(referenceLabel({ kind: 'step', number: 57 })).toBe('Go to step 57');
    expect(referenceLabel({ kind: 'note', number: 3 })).toBe('Go to note 3');
    expect(referenceLabel({ kind: 'step', number: 3, list: 'Bugs' })).toBe(
      'Go to step 3 of list Bugs',
    );
  });
});

describe('reports of a finished step', () => {
  it('links the lines a session writes when it finishes steps, in either language and case', () => {
    expect(linksOf(referenceSegments('Пункт 3 готов', anything))).toEqual(['step 3: Пункт 3']);
    expect(linksOf(referenceSegments('step 2 of list Ideas is done', anything))).toEqual([
      'step 2: step 2 of list Ideas',
    ]);
    expect(linksOf(referenceSegments('steps 1–3 are done', anything))).toEqual([
      'step 1: steps 1',
      'step 3: 3',
    ]);
    expect(linksOf(referenceSegments('ПУНКТЫ 4 и 5 сделаны', anything))).toEqual([
      'step 4: ПУНКТЫ 4',
      'step 5: 5',
    ]);
    expect(referenceSegments('пункт 5 списка Bugs закрыт', anything)[0]?.reference).toEqual({
      kind: 'step',
      number: 5,
      list: 'Bugs',
    });
  });

  it('reads the list after в списке, в список, из списка, in list and from list', () => {
    const listOf = (text: string) => referenceSegments(text, anything).find((s) => s.reference);
    expect(listOf('Добавил шагом 2 в список Bugs')).toEqual({
      text: 'шагом 2 в список Bugs',
      reference: { kind: 'step', number: 2, list: 'Bugs' },
    });
    expect(listOf('шаг 2 в списке Bugs закрыт')?.reference?.list).toBe('Bugs');
    expect(listOf('пункт 3 из списка «Bug fixes»')?.reference?.list).toBe('Bug fixes');
    expect(listOf('step 2 in list Bugs')?.reference?.list).toBe('Bugs');
    expect(listOf('step 2 in the list Bugs')?.reference?.list).toBe('Bugs');
    expect(listOf('step 2 from list Bugs')?.reference?.list).toBe('Bugs');
    expect(listOf('шаг 2 в Landing')?.reference?.list).toBeUndefined();
  });
});

describe('referencedStepStateOf', () => {
  it('names a step done, in progress, paused, queued or open', () => {
    expect(referencedStepStateOf('done', undefined)).toBe('done');
    expect(referencedStepStateOf('in-progress', undefined)).toBe('in progress');
    expect(referencedStepStateOf('needs-you', undefined)).toBe('in progress');
    expect(referencedStepStateOf('paused', undefined)).toBe('paused');
    expect(referencedStepStateOf('waiting', { kind: 'queued', place: 2 })).toBe('queued');
    expect(referencedStepStateOf('waiting', { kind: 'up-next' })).toBe('queued');
    expect(referencedStepStateOf('waiting', { kind: 'not-taken' })).toBe('open');
    expect(referencedStepStateOf('waiting', undefined)).toBe('open');
  });
});

describe('referenceSummaryOf', () => {
  it('heads a step with its number and list and keeps its state', () => {
    expect(
      referenceSummaryOf({ kind: 'step', number: 2, list: 'Ideas' }, 'Try a dark theme', 'open'),
    ).toEqual({ heading: 'Step 2 of list Ideas', text: 'Try a dark theme', state: 'open' });
  });

  it('heads a note with its number and gives it no state', () => {
    expect(referenceSummaryOf({ kind: 'note', number: 4 }, 'Decided on SQLite')).toEqual({
      heading: 'Note 4',
      text: 'Decided on SQLite',
    });
  });

  it('cuts a long text to its first 80 characters on one line', () => {
    const summary = referenceSummaryOf(
      { kind: 'step', number: 1 },
      `${'a'.repeat(90)}\nmore`,
      'done',
    );
    expect(summary.text).toBe(`${'a'.repeat(79)}…`);
    expect(referenceSummaryOf({ kind: 'step', number: 1 }, 'first line\nsecond', 'done').text).toBe(
      'first line second',
    );
  });
});
