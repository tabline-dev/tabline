import type { CardEvent } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { cardDeedText, cardEventDetail } from '../src/workbench/card-event-text.ts';

function event(overrides: Partial<CardEvent>): CardEvent {
  return {
    id: 1,
    at: '2026-12-15T10:00:00.000Z',
    by: 'user',
    action: 'added',
    subject: 'step',
    text: 'Patch',
    place: null,
    list: null,
    before: null,
    ...overrides,
  };
}

describe('the words for a card event', () => {
  it.each([
    [{ action: 'checked', place: '3', list: 'Bugs' }, 'checked step 3 of list Bugs'],
    [{ action: 'deleted', subject: 'substep', place: '3.2' }, 'deleted sub-step 3.2'],
    [{ action: 'moved', place: '1', before: '4' }, 'moved step 1 from 4'],
    [{ action: 'asked', place: '2' }, 'asked the session about step 2'],
    [{ action: 'asked', subject: 'substep', place: '2.1' }, 'asked the session about sub-step 2.1'],
    [{ action: 'asked', place: '2, 4' }, 'asked the session about steps 2, 4'],
    [{ subject: 'note' }, 'added a note'],
    [{ subject: 'card' }, 'created the card'],
    [
      { subject: 'card', action: 'moved', text: 'done', before: 'in_progress' },
      'moved the card from In progress to Done',
    ],
    [
      { subject: 'list', action: 'edited', text: 'Bugs', before: 'Ideas' },
      'renamed list Ideas to Bugs',
    ],
    [
      { subject: 'list', action: 'deleted', text: 'Bugs', before: '1' },
      'deleted list Bugs with 1 step',
    ],
    [{ subject: 'session', action: 'ended', text: 'd0dc0497-3a45' }, 'stopped a session'],
  ] satisfies [Partial<CardEvent>, string][])('say %o as "%s"', (overrides, words) => {
    expect(cardDeedText(event(overrides))).toBe(words);
  });

  it('show the old text only for an edit', () => {
    expect(cardEventDetail(event({ action: 'edited', before: 'Fix' }))).toEqual({
      text: 'Patch',
      before: 'Fix',
    });
    expect(cardEventDetail(event({ action: 'moved', before: '4' })).before).toBeNull();
    expect(cardEventDetail(event({ subject: 'session', text: 'd0dc0497-3a45' })).text).toBe(
      'd0dc0497',
    );
  });
});
