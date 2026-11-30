import { describe, expect, it } from 'vitest';
import { createCard } from '../src/cards.ts';
import { type HandoffKey, recordHandoff, takeHandoff } from '../src/handoff.ts';
import { ensureProject } from '../src/projects.ts';
import { tempDatabase } from './temp-database.ts';

const emptyKey: HandoffKey = {
  processId: null,
  tmuxSocket: null,
  tmuxServerPid: null,
  tmuxTarget: null,
};

const tmuxKey: HandoffKey = {
  processId: null,
  tmuxSocket: '/tmp/tmux-1000/default',
  tmuxServerPid: 42,
  tmuxTarget: '%3',
};

function setup() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
  return { db, card };
}

function ageHandoffs(db: ReturnType<typeof tempDatabase>, seconds: number): void {
  db.prepare(
    `UPDATE session_handoff SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' seconds')`,
  ).run(seconds);
}

describe('session handoff', () => {
  it('hands the card to a session in the same process', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    expect(takeHandoff(db, { ...emptyKey, processId: 100 }, 60)).toBe(card.id);
  });

  it('hands the card to a session in the same tmux pane', () => {
    const { db, card } = setup();
    recordHandoff(db, tmuxKey, card.id);
    expect(takeHandoff(db, { ...tmuxKey }, 60)).toBe(card.id);
  });

  it('matches on the process before looking at tmux', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...tmuxKey, processId: 100 }, card.id);
    expect(takeHandoff(db, { ...tmuxKey, processId: 200 }, 60)).toBeNull();
  });

  it('falls back to tmux when only one side knows the process', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...tmuxKey, processId: 100 }, card.id);
    expect(takeHandoff(db, tmuxKey, 60)).toBe(card.id);
  });

  it('hands nothing to a different process', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    expect(takeHandoff(db, { ...emptyKey, processId: 101 }, 60)).toBeNull();
  });

  it.each([
    ['socket', { tmuxSocket: '/tmp/other' }],
    ['server pid', { tmuxServerPid: 43 }],
    ['pane', { tmuxTarget: '%4' }],
  ])('hands nothing to a different tmux %s', (_name, change) => {
    const { db, card } = setup();
    recordHandoff(db, tmuxKey, card.id);
    expect(takeHandoff(db, { ...tmuxKey, ...change }, 60)).toBeNull();
  });

  it.each([
    ['nothing', emptyKey],
    [
      'a partial tmux triple',
      { ...emptyKey, tmuxSocket: '/tmp/tmux-1000/default', tmuxServerPid: 42 },
    ],
  ])('stores no handoff for a key with %s to identify the process', (_name, key) => {
    const { db, card } = setup();
    recordHandoff(db, key, card.id);
    expect(db.prepare('SELECT COUNT(*) AS total FROM session_handoff').get()).toEqual({ total: 0 });
  });

  it('never matches on a key with nothing in it', () => {
    const { db, card } = setup();
    recordHandoff(db, emptyKey, card.id);
    expect(takeHandoff(db, emptyKey, 60)).toBeNull();
  });

  it('never matches on an incomplete tmux triple', () => {
    const { db, card } = setup();
    const partial = { ...emptyKey, tmuxSocket: '/tmp/s', tmuxTarget: '%1' };
    recordHandoff(db, partial, card.id);
    expect(takeHandoff(db, partial, 60)).toBeNull();
  });

  it('can be taken only once', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    takeHandoff(db, { ...emptyKey, processId: 100 }, 60);
    expect(takeHandoff(db, { ...emptyKey, processId: 100 }, 60)).toBeNull();
  });

  it('drops a handoff older than the maximum age', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    ageHandoffs(db, 61);
    expect(takeHandoff(db, { ...emptyKey, processId: 100 }, 60)).toBeNull();
    expect(db.prepare('SELECT count(*) AS n FROM session_handoff').get()?.['n']).toBe(0);
  });

  it('clears out day-old handoffs nobody took when a new one is recorded', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    ageHandoffs(db, 86_401);
    recordHandoff(db, { ...emptyKey, processId: 200 }, card.id);
    expect(db.prepare('SELECT claude_pid FROM session_handoff').all()).toEqual([
      { claude_pid: 200 },
    ]);
  });

  it('hands over the newest card when one process recorded two', () => {
    const { db, card } = setup();
    const project = ensureProject(db, '/work/other');
    const newer = createCard(db, { projectId: project.id, title: 'Newer', createdBy: 'user' });
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    recordHandoff(db, { ...emptyKey, processId: 100 }, newer.id);
    expect(takeHandoff(db, { ...emptyKey, processId: 100 }, 60)).toBe(newer.id);
  });

  it('forgets a handoff when its card is deleted', () => {
    const { db, card } = setup();
    recordHandoff(db, { ...emptyKey, processId: 100 }, card.id);
    db.prepare('DELETE FROM card WHERE id = ?').run(card.id);
    expect(takeHandoff(db, { ...emptyKey, processId: 100 }, 60)).toBeNull();
  });
});
