import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { getCardView } from '../src/card-view.ts';
import { createCard, getCard, updateCard } from '../src/cards.ts';
import {
  addPlanItem,
  listPlanItems,
  markStepsSent,
  setPlanItemDone,
  setStepStatus,
  startPlanItem,
} from '../src/plan.ts';
import { ensureProject } from '../src/projects.ts';
import {
  endSessionsMissingFrom,
  getSession,
  recordRunStart,
  recordSession,
} from '../src/sessions.ts';
import {
  type QueueStep,
  type StepQueueMark,
  stepQueueMarksOf,
  stepQueueMarksOfView,
} from '../src/step-status.ts';
import { tempDatabase } from './temp-database.ts';

const runStart = '2026-12-11T10:00:00.000Z';
const before = '2026-12-11T09:00:00.000Z';
const firstSend = '2026-12-11T10:05:00.000Z';
const laterSend = '2026-12-11T10:06:00.000Z';

function step(id: number, overrides: Partial<QueueStep> = {}): QueueStep {
  return {
    id,
    done: false,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    awaitingSend: false,
    ...overrides,
  };
}

function marksOf(steps: readonly QueueStep[], runStartedAt: string | null) {
  const marks = stepQueueMarksOf(steps, runStartedAt);
  return steps.map((each) => marks.get(each.id) ?? null);
}

describe('the queue of steps sent to a session', () => {
  it('numbers sent steps in the order they were sent', () => {
    const steps = [step(1, { sentAt: laterSend }), step(2, { sentAt: firstSend }), step(3)];
    expect(marksOf(steps, runStart)).toEqual([
      { kind: 'queued', place: 2 },
      { kind: 'queued', place: 1 },
      null,
    ]);
  });

  it('breaks a tie between steps sent together by plan order', () => {
    const steps = [step(7, { sentAt: firstSend }), step(3, { sentAt: firstSend })];
    expect(marksOf(steps, runStart)).toEqual([
      { kind: 'queued', place: 1 },
      { kind: 'queued', place: 2 },
    ]);
  });

  it('leaves out started, done and paused steps and numbers the rest without gaps', () => {
    const steps = [
      step(1, { sentAt: firstSend, startedAt: firstSend }),
      step(2, { sentAt: firstSend, done: true }),
      step(3, { sentAt: firstSend, pausedAt: laterSend }),
      step(4, { sentAt: laterSend }),
    ];
    expect(marksOf(steps, runStart)).toEqual([null, null, null, { kind: 'queued', place: 1 }]);
  });

  it('marks steps auto-send still holds as up next, apart from the queue', () => {
    const steps = [step(1, { awaitingSend: true }), step(2, { sentAt: firstSend })];
    expect(marksOf(steps, runStart)).toEqual([{ kind: 'up-next' }, { kind: 'queued', place: 1 }]);
  });

  it('does not mark a paused or done step up next', () => {
    const steps = [
      step(1, { awaitingSend: true, pausedAt: firstSend }),
      step(2, { awaitingSend: true, done: true }),
    ];
    expect(marksOf(steps, runStart)).toEqual([null, null]);
  });

  it('says a step sent before the current run of the session was not taken', () => {
    const steps = [step(1, { sentAt: before }), step(2, { sentAt: firstSend })];
    expect(marksOf(steps, runStart)).toEqual([{ kind: 'not-taken' }, { kind: 'queued', place: 1 }]);
  });

  it('says every sent step was not taken while the card has no live session', () => {
    expect(marksOf([step(1, { sentAt: firstSend })], null)).toEqual([{ kind: 'not-taken' }]);
  });
});

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function cardWithSession() {
  const db = tempDatabase();
  const card = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Reproduce', 'Patch', 'Ship'],
  });
  recordSession(db, {
    id: sessionId,
    projectId: getCard(db, card.id).projectId,
    tmuxTarget: '%1',
    tmuxSocket: '/tmp/socket',
    tmuxServerPid: null,
    cardIdHint: card.id,
  });
  return { db, card };
}

function idsOf(db: DatabaseSync, cardId: number): number[] {
  return listPlanItems(db, cardId).map((item) => item.id);
}

function viewMarks(db: DatabaseSync, cardId: number): (StepQueueMark | null)[] {
  const view = getCardView(db, cardId);
  const marks = stepQueueMarksOfView(view);
  return view.items.map((item) => marks.get(item.id) ?? null);
}

function backdateSends(db: DatabaseSync, cardId: number): void {
  db.prepare('UPDATE plan_item SET sent_at = ? WHERE card_id = ? AND sent_at IS NOT NULL').run(
    before,
    cardId,
  );
}

describe('queue marks on a card', () => {
  it('shows the sent steps queued until the session starts one', () => {
    const { db, card } = cardWithSession();
    const [, patch, ship] = idsOf(db, card.id);
    markStepsSent(db, card.id, [patch ?? 0, ship ?? 0]);
    expect(viewMarks(db, card.id)).toEqual([
      null,
      { kind: 'queued', place: 1 },
      { kind: 'queued', place: 2 },
    ]);
    startPlanItem(db, card.id, 2);
    expect(viewMarks(db, card.id)).toEqual([null, null, { kind: 'queued', place: 1 }]);
  });

  it('does not queue a started step again once the session moves on to another', () => {
    const { db, card } = cardWithSession();
    markStepsSent(db, card.id, idsOf(db, card.id));
    startPlanItem(db, card.id, 1);
    startPlanItem(db, card.id, 2);
    expect(listPlanItems(db, card.id).map((item) => item.sentAt === null)).toEqual([
      true,
      true,
      false,
    ]);
    expect(viewMarks(db, card.id)).toEqual([null, null, { kind: 'queued', place: 1 }]);
  });

  it('forgets the send of a step once it is done', () => {
    const { db, card } = cardWithSession();
    markStepsSent(db, card.id, idsOf(db, card.id));
    setPlanItemDone(db, card.id, 1, true, sessionId);
    setPlanItemDone(db, card.id, 1, false, 'user');
    expect(listPlanItems(db, card.id)[0]?.sentAt).toBeNull();
  });

  it('marks a step held by auto-send up next', () => {
    const { db, card } = cardWithSession();
    updateCard(db, card.id, { autoSend: true });
    addPlanItem(db, card.id, 'Write the notes');
    expect(viewMarks(db, card.id)).toEqual([null, null, null, { kind: 'up-next' }]);
  });

  it('says sent steps were not taken once the session ended', () => {
    const { db, card } = cardWithSession();
    markStepsSent(db, card.id, idsOf(db, card.id).slice(1, 2));
    endSessionsMissingFrom(db, '/tmp/socket', 0, new Set());
    expect(viewMarks(db, card.id)[1]).toEqual({ kind: 'not-taken' });
  });

  it('says steps sent before the session was started again were not taken, and queues a resend', () => {
    const { db, card } = cardWithSession();
    const patch = idsOf(db, card.id)[1] ?? 0;
    markStepsSent(db, card.id, [patch]);
    backdateSends(db, card.id);
    recordRunStart(db, sessionId);
    expect(viewMarks(db, card.id)[1]).toEqual({ kind: 'not-taken' });
    markStepsSent(db, card.id, [patch]);
    expect(viewMarks(db, card.id)[1]).toEqual({ kind: 'queued', place: 1 });
  });

  it('keeps the send of a paused step and queues it again once resumed', () => {
    const { db, card } = cardWithSession();
    const patch = idsOf(db, card.id)[1] ?? 0;
    markStepsSent(db, card.id, [patch]);
    setStepStatus(db, card.id, patch, 'paused', 'user');
    expect(viewMarks(db, card.id)[1]).toBeNull();
    setStepStatus(db, card.id, patch, 'waiting', 'user');
    expect(viewMarks(db, card.id)[1]).toEqual({ kind: 'queued', place: 1 });
  });
});

describe('the current run of a session', () => {
  it('starts with the session', () => {
    const { db } = cardWithSession();
    const session = getSession(db, sessionId);
    expect(session.runStartedAt).toBe(session.startedAt);
  });

  it('starts again when an ended session is seen again', () => {
    const { db, card } = cardWithSession();
    db.prepare('UPDATE session SET run_started_at = ? WHERE id = ?').run(before, sessionId);
    endSessionsMissingFrom(db, '/tmp/socket', 0, new Set());
    recordSession(db, {
      id: sessionId,
      projectId: getCard(db, card.id).projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect(getSession(db, sessionId).runStartedAt > before).toBe(true);
  });

  it('keeps its start through sightings of a live session', () => {
    const { db, card } = cardWithSession();
    db.prepare('UPDATE session SET run_started_at = ? WHERE id = ?').run(before, sessionId);
    recordSession(db, {
      id: sessionId,
      projectId: getCard(db, card.id).projectId,
      tmuxTarget: '%1',
      tmuxSocket: '/tmp/socket',
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect(getSession(db, sessionId).runStartedAt).toBe(before);
  });

  it('starts again when the board launches the session anew', () => {
    const { db } = cardWithSession();
    db.prepare('UPDATE session SET run_started_at = ? WHERE id = ?').run(before, sessionId);
    expect(recordRunStart(db, sessionId).runStartedAt > before).toBe(true);
  });
});
