import type { StepQueueMark } from '@tracker/core/step-status';
import type { PlanItem, Session } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { clockTime } from '../src/time.ts';
import { type StepProgressFacts, stepProgressLines } from '../src/workbench/step-progress.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const now = Date.parse('2026-12-01T12:00:00.000Z');

function step(id: number, overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    id,
    cardId: 1,
    listId: 1,
    position: id,
    text: `Step ${String(id)}`,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    doneUnseen: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
    ...overrides,
  };
}

function liveSession(overrides: Partial<Session> = {}): Session {
  return {
    ...sessionSummaryOf('s1', {
      state: 'working',
      lastActivityAt: '2026-12-01T11:58:00.000Z',
    }).session,
    ...overrides,
  };
}

const current = step(1, { startedAt: '2026-12-01T11:48:00.000Z' });

function facts(overrides: Partial<StepProgressFacts> = {}): StepProgressFacts {
  return {
    step: current,
    session: liveSession(),
    openQuestion: false,
    working: { name: 'Main', steps: [current, step(2), step(3), step(4, { done: true })] },
    queueMarks: new Map<number, StepQueueMark>([[2, { kind: 'queued', place: 1 }]]),
    now,
    ...overrides,
  };
}

function textOf(lines: ReturnType<typeof stepProgressLines>, label: string): string | undefined {
  return lines.find((line) => line.label === label)?.text;
}

describe('stepProgressLines', () => {
  it('says how long the step is in work, what the session does, its last activity and what is left', () => {
    expect(stepProgressLines(facts())).toEqual([
      { label: 'In work', text: `12 min, since ${clockTime('2026-12-01T11:48:00.000Z')}` },
      { label: 'Session', text: 'working' },
      { label: 'Last activity', text: '2 min ago' },
      { label: 'Left', text: '1 queued, 2 open in Main' },
    ]);
  });

  it('counts hours and minutes for a long step', () => {
    const long = step(1, { startedAt: '2026-12-01T09:35:00.000Z' });
    expect(textOf(stepProgressLines(facts({ step: long })), 'In work')).toMatch(/^2 h 25 min, /);
  });

  it('names the question the session waits on, in brief', () => {
    const asking = liveSession({
      state: 'asking',
      askingMessage: `Which database should I use?\nDetails follow ${'x'.repeat(200)}`,
    });
    expect(textOf(stepProgressLines(facts({ session: asking })), 'Session')).toBe(
      'waiting for your answer: Which database should I use?',
    );
    expect(
      textOf(
        stepProgressLines(
          facts({ session: liveSession({ askingMessage: 'y'.repeat(200) }), openQuestion: true }),
        ),
        'Session',
      ),
    ).toBe(`waiting for your answer: ${'y'.repeat(99)}…`);
  });

  it('says why and until when the session is paused', () => {
    const usage = liveSession({
      state: 'paused',
      pauseReason: 'usage',
      pausedUntil: '2026-12-01T15:00:00.000Z',
    });
    expect(textOf(stepProgressLines(facts({ session: usage })), 'Session')).toBe(
      `paused at the usage limit until ${clockTime('2026-12-01T15:00:00.000Z')}`,
    );
    const manual = liveSession({ state: 'paused', pauseReason: 'manual' });
    expect(textOf(stepProgressLines(facts({ session: manual })), 'Session')).toBe('paused by you');
  });

  it('adds what the session last said once it has stopped working', () => {
    const idle = liveSession({ state: 'done', lastMessage: 'Tests pass.\nAll good.' });
    const lines = stepProgressLines(facts({ session: idle }));
    expect(textOf(lines, 'Session')).toBe('finished its turn');
    expect(textOf(lines, 'Last said')).toBe('Tests pass.');
  });

  it('says the session is not running when there is none', () => {
    const lines = stepProgressLines(facts({ session: null }));
    expect(textOf(lines, 'Session')).toBe('not running');
    expect(textOf(lines, 'Last activity')).toBeUndefined();
  });

  it('says nothing is left when no other step is queued or open', () => {
    const alone = facts({ working: { name: 'Main', steps: [current] }, queueMarks: new Map() });
    expect(textOf(stepProgressLines(alone), 'Left')).toBe('nothing queued or open');
  });
});
