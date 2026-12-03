import { describe, expect, it } from 'vitest';
import { sessionsToAdd, sessionTitleOf } from '../src/workbench/session-list.ts';
import { sessionSummaryOf } from './session-summaries.ts';

describe('sessionTitleOf', () => {
  it('names a session by its card title when it has a card', () => {
    expect(
      sessionTitleOf(
        sessionSummaryOf('a', { cardId: 3, cardTitle: 'Fix login', lastMessage: 'x' }),
      ),
    ).toBe('Fix login');
  });

  it('names a session without a card by its Claude Code session title before its last message', () => {
    expect(
      sessionTitleOf(
        sessionSummaryOf('a', { title: 'Трекер для агент-сессий', lastMessage: 'Shall I push?' }),
      ),
    ).toBe('Трекер для агент-сессий');
  });

  it('names a session with a card by its card title before its session title', () => {
    expect(
      sessionTitleOf(sessionSummaryOf('a', { cardId: 3, cardTitle: 'Fix login', title: 'Other' })),
    ).toBe('Fix login');
  });

  it('names a session without a card by the first line of its last message', () => {
    expect(
      sessionTitleOf(sessionSummaryOf('a', { lastMessage: '  Shall I push?\nDetails follow' })),
    ).toBe('Shall I push?');
  });

  it('names a session that said nothing yet a new session', () => {
    expect(sessionTitleOf(sessionSummaryOf('a'))).toBe('New session');
    expect(sessionTitleOf(sessionSummaryOf('b', { lastMessage: ' \nlater' }))).toBe('New session');
  });
});

describe('sessionsToAdd', () => {
  it('leaves out the sessions whose card is an open tab and keeps the order', () => {
    const sessions = [
      sessionSummaryOf('shown', { cardId: 1 }),
      sessionSummaryOf('loose'),
      sessionSummaryOf('hidden', { cardId: 2 }),
    ];
    expect(sessionsToAdd(sessions, [1, 5]).map((entry) => entry.session.id)).toEqual([
      'loose',
      'hidden',
    ]);
  });
});
