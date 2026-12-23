import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createCard, getCard } from '../src/cards.ts';
import { SessionAlreadyHasCard, SessionHasNoCard, SessionNotFound } from '../src/errors.ts';
import { ensureProject } from '../src/projects.ts';
import {
  attachSessionToCard,
  cardOfSession,
  createCardForSession,
  endSessionsMissingFrom,
  getSession,
  listLiveSessions,
  markReplySeen,
  pauseSession,
  pidSightedLaterByAnotherSession,
  recordLaunch,
  recordQuestion,
  recordSession,
  recordStop,
  recordToolActivity,
  rememberClaudeArgs,
  replaceClaudeArgs,
  type SessionSighting,
  sessionsOfCard,
  setSessionState,
  tmuxSocketsInUse,
  tmuxSocketsRecorded,
} from '../src/sessions.ts';
import { tempDatabase } from './temp-database.ts';

function setup() {
  const db = tempDatabase();
  const project = ensureProject(db, '/work/app');
  const card = createCard(db, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
  const sighting = (overrides: Partial<SessionSighting> = {}): SessionSighting => ({
    id: 's1',
    projectId: project.id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
    ...overrides,
  });
  return { db, card, sighting };
}

describe('recordSession', () => {
  it('records the folder a session started in and keeps it through sightings without one', () => {
    const { db, sighting } = setup();
    expect(recordSession(db, sighting({ cwd: '/work/app/web' })).cwd).toBe('/work/app/web');
    expect(recordSession(db, sighting()).cwd).toBe('/work/app/web');
    expect(recordSession(db, sighting({ cwd: '/work/app/api' })).cwd).toBe('/work/app/api');
  });

  it('keeps the Claude arguments a session was launched with through sightings without them', () => {
    const { db, sighting } = setup();
    expect(recordSession(db, sighting()).claudeArgs).toBeNull();
    const channels = ['--channels', 'plugin:telegram@claude-plugins-official'];
    expect(recordSession(db, sighting({ claudeArgs: channels })).claudeArgs).toEqual(channels);
    expect(recordSession(db, sighting()).claudeArgs).toEqual(channels);
    expect(
      recordSession(db, sighting({ claudeArgs: [], claudeArgsOfNewLaunch: true })).claudeArgs,
    ).toEqual([]);
  });

  it('keeps stored Claude arguments against sightings that are not a new launch', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ claudeArgs: ['--model', 'opus'], claudeArgsOfNewLaunch: true }));
    replaceClaudeArgs(db, 's1', ['--model', 'sonnet']);
    expect(recordSession(db, sighting({ claudeArgs: ['--model', 'opus'] })).claudeArgs).toEqual([
      '--model',
      'sonnet',
    ]);
  });

  it('keeps arguments with spaces, quotes and semicolons exactly', () => {
    const { db, sighting } = setup();
    const awkward = ['--append-system-prompt', 'say "hi"; then stop', '', 'a\\;'];
    recordSession(db, sighting({ claudeArgs: awkward }));
    expect(getSession(db, 's1').claudeArgs).toEqual(awkward);
  });

  it('remembers arguments read elsewhere only for a session that has none yet', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    expect(rememberClaudeArgs(db, 's1', ['--channels', 'x']).claudeArgs).toEqual([
      '--channels',
      'x',
    ]);
    expect(rememberClaudeArgs(db, 's1', ['--model', 'y']).claudeArgs).toEqual(['--channels', 'x']);
  });

  it('replaces the remembered launch arguments when asked to', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    rememberClaudeArgs(db, 's1', ['--channels', 'x']);
    expect(replaceClaudeArgs(db, 's1', ['--model', 'y']).claudeArgs).toEqual(['--model', 'y']);
  });

  it('stores the Claude Code process id of the latest sighting', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ claudePid: 42 }));
    expect(recordSession(db, sighting({ claudePid: 43 })).claudePid).toBe(43);
    expect(recordSession(db, sighting()).claudePid).toBeNull();
  });

  it('stores the session title with its kind', () => {
    const { db, sighting } = setup();
    expect(
      recordSession(db, sighting({ title: { text: 'Трекер для агент-сессий', kind: 'ai-title' } })),
    ).toMatchObject({ title: 'Трекер для агент-сессий', titleKind: 'ai-title' });
  });

  it('replaces the title with a later one of the same or a higher kind', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ title: { text: 'First guess', kind: 'ai-title' } }));
    expect(
      recordSession(db, sighting({ title: { text: 'Second guess', kind: 'ai-title' } })).title,
    ).toBe('Second guess');
    expect(
      recordSession(db, sighting({ title: { text: 'Named agent', kind: 'agent-name' } })),
    ).toMatchObject({ title: 'Named agent', titleKind: 'agent-name' });
  });

  it('keeps a renamed title when a later sighting only brings a lower kind', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ title: { text: 'My rename', kind: 'custom-title' } }));
    expect(
      recordSession(db, sighting({ title: { text: 'Generated', kind: 'ai-title' } })),
    ).toMatchObject({ title: 'My rename', titleKind: 'custom-title' });
  });

  it('keeps the title when a sighting brings none', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ title: { text: 'Generated', kind: 'ai-title' } }));
    expect(recordSession(db, sighting()).title).toBe('Generated');
  });

  it('records a new session as idle and without a card', () => {
    const { db, sighting } = setup();
    expect(recordSession(db, sighting())).toMatchObject({ id: 's1', state: 'idle', cardId: null });
  });

  it('attaches a new session to the hinted card and starts the card', () => {
    const { db, card, sighting } = setup();
    expect(recordSession(db, sighting({ cardIdHint: card.id })).cardId).toBe(card.id);
    expect(getCard(db, card.id).status).toBe('in_progress');
  });

  it('ignores a hint that points at a missing card', () => {
    const { db, sighting } = setup();
    expect(recordSession(db, sighting({ cardIdHint: 404 })).cardId).toBeNull();
  });

  it('keeps the existing card when the same session is seen again with another hint', () => {
    const { db, card, sighting } = setup();
    const other = createCard(db, { projectId: card.projectId, title: 'Other', createdBy: 'user' });
    recordSession(db, sighting({ cardIdHint: card.id }));
    expect(recordSession(db, sighting({ cardIdHint: other.id })).cardId).toBe(card.id);
  });

  it('attaches a known session without a card to a later hint', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting());
    expect(recordSession(db, sighting({ cardIdHint: card.id })).cardId).toBe(card.id);
  });

  it('revives an ended session as idle when it is seen again', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'ended');
    expect(recordSession(db, sighting()).state).toBe('idle');
  });

  it('forgets the tmux pane, socket and server when a later sighting is outside tmux', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3', tmuxSocket: socketA, tmuxServerPid: 100 }));
    expect(recordSession(db, sighting())).toMatchObject({
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
    });
  });

  it('does not end again a session resumed outside tmux after it ended', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3', tmuxSocket: socketA, tmuxServerPid: 100 }));
    setSessionState(db, 's1', 'ended');
    recordSession(db, sighting());
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('takes pane, socket and server from the latest sighting together', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%3', tmuxSocket: socketA, tmuxServerPid: 100 }));
    expect(
      recordSession(db, sighting({ tmuxTarget: '%7', tmuxSocket: socketB, tmuxServerPid: 200 })),
    ).toMatchObject({ tmuxTarget: '%7', tmuxSocket: socketB, tmuxServerPid: 200 });
  });
});

describe('session state', () => {
  it('stores the last message and marks the turn done on stop', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'working');
    expect(recordStop(db, 's1', 'All tests pass')).toMatchObject({
      state: 'done',
      lastMessage: 'All tests pass',
    });
  });

  it('keeps the previous last message when a stop has none', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', 'All tests pass');
    expect(recordStop(db, 's1', null).lastMessage).toBe('All tests pass');
  });

  it('throws SessionNotFound for an unknown session', () => {
    expect(() => setSessionState(tempDatabase(), 'ghost', 'working')).toThrow(SessionNotFound);
  });
});

describe('a question to the user', () => {
  it('marks the session asking with the question', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', 'All tests pass');
    expect(recordQuestion(db, 's1', 'Claude needs your permission to use Bash')).toMatchObject({
      state: 'asking',
      askingMessage: 'Claude needs your permission to use Bash',
      lastMessage: 'All tests pass',
    });
  });

  it('keeps a paused session paused without a question', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    pauseSession(db, 's1', 'manual', null);
    expect(recordQuestion(db, 's1', 'Claude needs your permission')).toMatchObject({
      state: 'paused',
      askingMessage: null,
    });
  });

  it.each([
    ['a stop', (db: DatabaseSync) => recordStop(db, 's1', null)],
    ['a prompt', (db: DatabaseSync) => setSessionState(db, 's1', 'working')],
    ['a pause', (db: DatabaseSync) => pauseSession(db, 's1', 'manual', null)],
    ['the end', (db: DatabaseSync) => setSessionState(db, 's1', 'ended')],
  ])('forgets the question on %s', (_, leave) => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordQuestion(db, 's1', 'Which port?');
    leave(db);
    expect(getSession(db, 's1').askingMessage).toBeNull();
  });
});

describe('reply seen', () => {
  it('turns a session whose turn is done idle and keeps its last message', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', 'All tests pass');
    expect(markReplySeen(db, 's1')).toMatchObject({ state: 'idle', lastMessage: 'All tests pass' });
  });

  it('keeps a session that asks the user asking', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'asking');
    expect(markReplySeen(db, 's1').state).toBe('asking');
  });

  it('keeps a working session working', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'working');
    expect(markReplySeen(db, 's1').state).toBe('working');
  });

  it('refuses a session the tracker does not know', () => {
    const { db } = setup();
    expect(() => markReplySeen(db, 'missing')).toThrow(SessionNotFound);
  });
});

describe('tool activity', () => {
  const longAgo = '2026-01-01T00:00:00.000Z';

  function lastActivityAt(db: DatabaseSync): unknown {
    return db.prepare("SELECT last_activity_at FROM session WHERE id = 's1'").get()?.[
      'last_activity_at'
    ];
  }

  it.each(['done', 'idle'] as const)(
    'marks the session working from %s and refreshes its activity time',
    (state) => {
      const { db, sighting } = setup();
      recordSession(db, sighting());
      setSessionState(db, 's1', state);
      db.prepare("UPDATE session SET last_activity_at = ? WHERE id = 's1'").run(longAgo);
      recordToolActivity(db, 's1', { endsAsking: false, fromSubagent: false });
      expect(getSession(db, 's1').state).toBe('working');
      expect(lastActivityAt(db)).not.toBe(longAgo);
    },
  );

  it.each(['done', 'idle'] as const)(
    'leaves a %s session alone when only a subagent uses a tool after the turn ended',
    (state) => {
      const { db, sighting } = setup();
      recordSession(db, sighting());
      setSessionState(db, 's1', state);
      db.prepare("UPDATE session SET last_activity_at = ? WHERE id = 's1'").run(longAgo);
      recordToolActivity(db, 's1', { endsAsking: false, fromSubagent: true });
      expect(getSession(db, 's1').state).toBe(state);
      expect(lastActivityAt(db)).toBe(longAgo);
    },
  );

  it('refreshes a working session from subagent tool activity', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'working');
    db.prepare("UPDATE session SET last_activity_at = ? WHERE id = 's1'").run(longAgo);
    recordToolActivity(db, 's1', { endsAsking: false, fromSubagent: true });
    expect(getSession(db, 's1').state).toBe('working');
    expect(lastActivityAt(db)).not.toBe(longAgo);
  });

  it('keeps a session asking when the tool activity cannot have answered the question', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordQuestion(db, 's1', 'Claude needs your permission to use Bash');
    recordToolActivity(db, 's1', { endsAsking: false, fromSubagent: false });
    expect(getSession(db, 's1')).toMatchObject({
      state: 'asking',
      askingMessage: 'Claude needs your permission to use Bash',
    });
  });

  it('leaves asking and forgets the question once the tool activity answers it', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordQuestion(db, 's1', 'Claude needs your permission to use Bash');
    recordToolActivity(db, 's1', { endsAsking: true, fromSubagent: false });
    expect(getSession(db, 's1')).toMatchObject({ state: 'working', askingMessage: null });
  });

  it('leaves an ended session ended', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'ended');
    recordToolActivity(db, 's1', { endsAsking: true, fromSubagent: false });
    expect(getSession(db, 's1').state).toBe('ended');
  });

  it('refreshes the activity time of a working session from an earlier minute', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'working');
    db.prepare("UPDATE session SET last_activity_at = ? WHERE id = 's1'").run(longAgo);
    recordToolActivity(db, 's1', { endsAsking: false, fromSubagent: false });
    expect(lastActivityAt(db)).not.toBe(longAgo);
  });

  it('writes nothing while the session already works and was active this minute', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'working');
    const startOfThisMinute = "strftime('%Y-%m-%dT%H:%M:00.000Z', 'now')";
    db.prepare(`UPDATE session SET last_activity_at = ${startOfThisMinute} WHERE id = 's1'`).run();
    const before = lastActivityAt(db);
    const totalChanges = () => db.prepare('SELECT total_changes() AS n').get()?.['n'];
    const changesBefore = totalChanges();
    recordToolActivity(db, 's1', { endsAsking: true, fromSubagent: false });
    expect(totalChanges()).toBe(changesBefore);
    expect(lastActivityAt(db)).toBe(before);
  });

  it('keeps a paused session paused with its pause', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    pauseSession(db, 's1', 'usage', '2030-01-01T00:00:00.000Z');
    recordToolActivity(db, 's1', { endsAsking: true, fromSubagent: false });
    expect(getSession(db, 's1')).toMatchObject({
      state: 'paused',
      pauseReason: 'usage',
      pausedUntil: '2030-01-01T00:00:00.000Z',
    });
  });

  it('records nothing for a session it has never seen', () => {
    const db = tempDatabase();
    recordToolActivity(db, 'ghost', { endsAsking: true, fromSubagent: false });
    expect(db.prepare('SELECT count(*) AS n FROM session').get()?.['n']).toBe(0);
  });
});

describe('session and card', () => {
  it('throws SessionHasNoCard when the session has no card', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    expect(() => cardOfSession(db, 's1')).toThrow(SessionHasNoCard);
  });

  it('returns the card a session was attached to', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting());
    attachSessionToCard(db, 's1', card.id);
    expect(cardOfSession(db, 's1').id).toBe(card.id);
  });

  it('lists the newest session of a card first', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting({ id: 'older', cardIdHint: card.id }));
    recordSession(db, sighting({ id: 'newer', cardIdHint: card.id }));
    expect(sessionsOfCard(db, card.id).map((session) => session.id)).toEqual(['newer', 'older']);
  });
});

const socketA = '/tmp/tmux-1000/a';
const socketB = '/tmp/tmux-1000/b';

describe('endSessionsMissingFrom', () => {
  it('ends a session recorded under another server pid although its pane id is live', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%0', tmuxSocket: socketA, tmuxServerPid: 100 }));
    expect(endSessionsMissingFrom(db, socketA, 200, new Set(['%0']))).toBe(1);
    expect(getSession(db, 's1').state).toBe('ended');
  });

  it('keeps a session recorded without a server pid whose pane id is live', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%0', tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 200, new Set(['%0']))).toBe(0);
  });

  it('ends a session whose target is not live on its socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1', tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set(['%2']))).toBe(1);
    expect(getSession(db, 's1').state).toBe('ended');
  });

  it('keeps a session whose target is live', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%2', tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set(['%2']))).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('keeps a session that has no target', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxSocket: socketA }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('keeps a session recorded without a socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1' }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('keeps a session that runs under another socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1', tmuxSocket: socketB }));
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
    expect(getSession(db, 's1').state).toBe('idle');
  });

  it('does not count a session that already ended', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ tmuxTarget: '%1', tmuxSocket: socketA }));
    setSessionState(db, 's1', 'ended');
    expect(endSessionsMissingFrom(db, socketA, 100, new Set())).toBe(0);
  });

  it('counts only the sessions that changed', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'gone', tmuxTarget: '%1', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'alive', tmuxTarget: '%2', tmuxSocket: socketA }));
    recordSession(
      db,
      sighting({ id: 'also-gone', tmuxTarget: 'tabline-0a1b2c3d', tmuxSocket: socketA }),
    );
    expect(endSessionsMissingFrom(db, socketA, 100, new Set(['%2']))).toBe(2);
  });
});

describe('tmuxSocketsInUse', () => {
  it('lists each socket of the live sessions with a target once', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'a1', tmuxTarget: '%1', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'a2', tmuxTarget: '%2', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'b1', tmuxTarget: '%1', tmuxSocket: socketB }));
    expect(tmuxSocketsInUse(db)).toEqual([socketA, socketB]);
  });

  it('leaves out ended sessions, sessions without a target and sessions without a socket', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'ended', tmuxTarget: '%1', tmuxSocket: socketA }));
    setSessionState(db, 'ended', 'ended');
    recordSession(db, sighting({ id: 'no-target', tmuxSocket: socketB }));
    recordSession(db, sighting({ id: 'no-socket', tmuxTarget: '%3' }));
    expect(tmuxSocketsInUse(db)).toEqual([]);
  });
});

describe('tmuxSocketsRecorded', () => {
  it('lists every socket any session was seen on once, ended sessions included', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'ended', tmuxTarget: '%1', tmuxSocket: socketB }));
    setSessionState(db, 'ended', 'ended');
    recordSession(db, sighting({ id: 'a1', tmuxTarget: '%1', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'a2', tmuxTarget: '%2', tmuxSocket: socketA }));
    recordSession(db, sighting({ id: 'no-socket', tmuxTarget: '%3' }));
    expect(tmuxSocketsRecorded(db)).toEqual([socketA, socketB]);
  });
});

describe('listLiveSessions', () => {
  function setActivity(db: ReturnType<typeof setup>['db'], sessionId: string, at: string) {
    db.prepare('UPDATE session SET last_activity_at = ? WHERE id = ?').run(at, sessionId);
  }

  it('lists sessions that have not ended, newest activity first', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 'older' }));
    recordSession(db, sighting({ id: 'newer' }));
    recordSession(db, sighting({ id: 'gone' }));
    setActivity(db, 'older', '2026-12-01T10:00:00.000Z');
    setActivity(db, 'newer', '2026-12-01T11:00:00.000Z');
    setSessionState(db, 'gone', 'ended');
    expect(listLiveSessions(db).map((summary) => summary.session.id)).toEqual(['newer', 'older']);
  });

  it('names the project and the card of each session, if it has one', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting({ id: 'bound', cardIdHint: card.id }));
    recordSession(db, sighting({ id: 'loose' }));
    setActivity(db, 'bound', '2026-12-01T11:00:00.000Z');
    setActivity(db, 'loose', '2026-12-01T10:00:00.000Z');
    expect(listLiveSessions(db)).toMatchObject([
      { session: { id: 'bound', cardId: card.id }, projectName: 'app', cardTitle: 'Fix login' },
      { session: { id: 'loose', cardId: null }, projectName: 'app', cardTitle: null },
    ]);
  });

  it('gives the full path of the project of each session', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    expect(listLiveSessions(db)).toMatchObject([{ projectPath: '/work/app' }]);
  });

  it('lists several live sessions of one card once, by the most recently active', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting({ id: 'earlier', cardIdHint: card.id }));
    recordSession(db, sighting({ id: 'later', cardIdHint: card.id }));
    recordSession(db, sighting({ id: 'loose-a' }));
    recordSession(db, sighting({ id: 'loose-b' }));
    setActivity(db, 'earlier', '2026-12-01T10:00:00.000Z');
    setActivity(db, 'later', '2026-12-01T12:00:00.000Z');
    setActivity(db, 'loose-a', '2026-12-01T11:00:00.000Z');
    setActivity(db, 'loose-b', '2026-12-01T09:00:00.000Z');
    expect(listLiveSessions(db).map((summary) => summary.session.id)).toEqual([
      'later',
      'loose-a',
      'loose-b',
    ]);
  });

  it('ranks only the chosen sessions, so a chosen session shows even when a newer one shares its card', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting({ id: 'chosen', cardIdHint: card.id }));
    recordSession(db, sighting({ id: 'newer', cardIdHint: card.id }));
    setActivity(db, 'chosen', '2026-12-01T10:00:00.000Z');
    setActivity(db, 'newer', '2026-12-01T12:00:00.000Z');
    expect(
      listLiveSessions(db, { onlySessionIds: ['chosen'] }).map((summary) => summary.session.id),
    ).toEqual(['chosen']);
  });
});

describe('createCardForSession', () => {
  it('creates a card in progress in the session project and binds the session to it', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', 'Refactor the login form\nThen run the tests');
    const view = createCardForSession(db, 's1');
    expect(view.card).toMatchObject({
      projectId: card.projectId,
      title: 'Refactor the login form',
      status: 'in_progress',
      createdBy: 'user',
    });
    expect(view.sessions.map((session) => session.id)).toEqual(['s1']);
    expect(getSession(db, 's1').cardId).toBe(view.card.id);
  });

  it('names the card after the Claude Code session title before the last message', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ title: { text: 'Трекер для агент-сессий', kind: 'ai-title' } }));
    recordStop(db, 's1', 'Refactor the login form');
    expect(createCardForSession(db, 's1').card.title).toBe('Трекер для агент-сессий');
  });

  it('cuts a long first line of the last message to 60 characters', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', `  ${'a'.repeat(59)}bcdef  `);
    expect(createCardForSession(db, 's1').card.title).toBe(`${'a'.repeat(59)}b`);
  });

  it('names the card after the project folder when the session has no last message', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    expect(createCardForSession(db, 's1').card.title).toBe('Session in app');
  });

  it('names the card after the project folder when the last message starts blank', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', '   \nsecond line');
    expect(createCardForSession(db, 's1').card.title).toBe('Session in app');
  });

  it('refuses a session that already has a card and names that card', () => {
    const { db, card, sighting } = setup();
    recordSession(db, sighting({ cardIdHint: card.id }));
    expect(() => createCardForSession(db, 's1')).toThrow(
      expect.objectContaining({ name: SessionAlreadyHasCard.name, cardId: card.id }),
    );
  });

  it('refuses an unknown session and creates no card', () => {
    const { db } = setup();
    expect(() => createCardForSession(db, 'missing')).toThrow(SessionNotFound);
    expect(db.prepare('SELECT count(*) AS count FROM card').get()).toEqual({ count: 1 });
  });
});

describe('recordLaunch', () => {
  const launch = {
    tmuxTarget: 'tabline-0a1b2c3d',
    tmuxSocket: '/tmp/tmux-1000/board',
    tmuxServerPid: 77,
    claudePid: 4321,
  };

  it('records the tmux target, socket and process of a launch at once', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ claudePid: 42 }));
    expect(recordLaunch(db, 's1', launch)).toMatchObject(launch);
  });

  it('brings an ended session back to idle so its terminal can attach', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    setSessionState(db, 's1', 'ended');
    expect(recordLaunch(db, 's1', launch).state).toBe('idle');
  });

  it('keeps the state of a live session', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting());
    recordStop(db, 's1', null);
    expect(recordLaunch(db, 's1', launch).state).toBe('done');
  });

  it('throws SessionNotFound for an unknown session', () => {
    expect(() => recordLaunch(tempDatabase(), 'ghost', launch)).toThrow(SessionNotFound);
  });
});

describe('pidSightedLaterByAnotherSession', () => {
  it('is false when no other session was seen with the process', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ claudePid: 42 }));
    recordSession(db, sighting({ id: 's2', claudePid: 43 }));
    expect(pidSightedLaterByAnotherSession(db, 's1', 42)).toBe(false);
  });

  it('is true when another session was seen with the same process afterwards', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ claudePid: 42 }));
    recordSession(db, sighting({ id: 's2', claudePid: 42 }));
    expect(pidSightedLaterByAnotherSession(db, 's1', 42)).toBe(true);
  });

  it('is false when the session itself was seen with the process last', () => {
    const { db, sighting } = setup();
    recordSession(db, sighting({ id: 's2', claudePid: 42 }));
    db.prepare(
      "UPDATE session SET last_activity_at = '2000-01-01T00:00:00.000Z' WHERE id = 's2'",
    ).run();
    recordSession(db, sighting({ claudePid: 42 }));
    expect(pidSightedLaterByAnotherSession(db, 's1', 42)).toBe(false);
  });
});
