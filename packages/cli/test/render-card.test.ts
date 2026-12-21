import type { Attachment, CardView, Note, PlanItem, PlanList, Session } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { renderCard, truncationMarker } from '../src/render-card.ts';

const at = '2026-11-27T10:00:00.000Z';

const item = (position: number, text: string, done: boolean): PlanItem => ({
  id: position,
  cardId: 12,
  listId: 1,
  position,
  text,
  done,
  doneAt: done ? at : null,
  doneBy: done ? 'user' : null,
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
});

const note = (id: number, author: string, body: string): Note => ({
  id,
  cardId: 12,
  author,
  body,
  createdAt: at,
  attachments: [],
});

const main: PlanList = { id: 1, cardId: 12, name: 'Main', position: 1, working: true };

const view = (overrides: Partial<CardView> = {}): CardView => ({
  card: {
    id: 12,
    projectId: 1,
    title: 'Fix login',
    description: 'Users get logged out',
    status: 'in_progress',
    createdBy: 'agent',
    createdAt: at,
    updatedAt: at,
    autoSend: false,
    pauseAtPercent: null,
  },
  project: { id: 1, path: '/work/app', name: 'app' },
  lists: [main],
  items: [item(1, 'Reproduce', true), item(2, 'Patch', false)],
  notes: [note(1, 'user', 'Check Safari'), note(2, '0123456789abcdef', 'Patched cookie path')],
  sessions: [],
  question: null,
  pastQuestions: [],
  ...overrides,
});

describe('renderCard', () => {
  it('prints the path of a shared file beside its link, so the session can name the file', () => {
    const [note] = view().notes;
    if (note === undefined) throw new Error('the view has no note');
    const body = '[Privacy, draft](tabline-file:7) and [Gone](tabline-file:8)';
    const rendered = renderCard(view({ notes: [{ ...note, body }] }), {
      pathOfFile: (fileId) => (fileId === 7 ? '/work/privacy.html' : null),
    });
    expect(rendered).toContain(
      '[Privacy, draft](tabline-file:7) (file: /work/privacy.html) and [Gone](tabline-file:8)',
    );
  });

  it('shows the card, its plan with progress and its notes', () => {
    expect(renderCard(view())).toBe(
      [
        'Tracker card #12: Fix login [in_progress]',
        'Project: app (/work/app)',
        '',
        'Users get logged out',
        '',
        'Plan (1/2 done):',
        '  [x] 1. Reproduce',
        '  [ ] 2. Patch',
        '',
        'Notes:',
        '- note 1, 2026-11-27 10:00 UTC, you: Check Safari',
        '- note 2, 2026-11-27 10:00 UTC, session 01234567: Patched cookie path',
      ].join('\n'),
    );
  });

  it('names the status of a step only when it is in progress, paused or needs you', () => {
    const plan = (question: CardView['question']) =>
      renderCard(
        view({
          items: [
            item(1, 'Reproduce', true),
            { ...item(2, 'Patch', false), startedAt: at },
            { ...item(3, 'Ship', false), pausedAt: at },
            item(4, 'Announce', false),
          ],
          question,
        }),
      );
    expect(plan(null)).toContain(
      [
        '  [x] 1. Reproduce',
        '  [ ] 2. Patch (in progress)',
        '  [ ] 3. Ship (paused)',
        '  [ ] 4. Announce',
        '',
      ].join('\n'),
    );
    const asked = {
      id: 1,
      sessionId: 's1',
      toolUseId: 't1',
      questions: [{ question: 'Which?', header: '', multiSelect: false, options: [] }],
      createdAt: at,
    };
    expect(plan(asked)).toContain('  [ ] 2. Patch (needs you)\n  [ ] 3. Ship (paused)\n');
  });

  it('numbers the steps queued for the session and marks no other waiting step', () => {
    const runStartedAt = '2026-11-27T09:00:00.000Z';
    const session: Session = {
      id: 's1',
      projectId: 1,
      cardId: 12,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      state: 'working',
      startedAt: runStartedAt,
      runStartedAt,
      lastActivityAt: at,
      lastMessage: null,
      title: null,
      titleKind: null,
      claudePid: null,
      contextCardId: null,
      pausedUntil: null,
      pauseReason: null,
      contextPercent: null,
      costUsd: null,
      cwd: null,
      askingMessage: null,
      claudeArgs: null,
      icon: null,
      runningAgents: 0,
    };
    const rendered = renderCard(
      view({
        sessions: [session],
        items: [
          { ...item(1, 'Reproduce', false), startedAt: at },
          { ...item(2, 'Patch', false), sentAt: '2026-11-27T10:02:00.000Z' },
          { ...item(3, 'Ship', false), sentAt: '2026-11-27T10:01:00.000Z' },
          { ...item(4, 'Announce', false), sentAt: '2026-11-27T08:00:00.000Z' },
          { ...item(5, 'Close', false), awaitingSend: true },
        ],
      }),
    );
    expect(rendered).toContain(
      [
        '  [ ] 1. Reproduce (in progress)',
        '  [ ] 2. Patch (queued 2)',
        '  [ ] 3. Ship (queued 1)',
        '  [ ] 4. Announce',
        '  [ ] 5. Close',
      ].join('\n'),
    );
  });

  it('marks a step sent to a live session out of reach as queued without a place', () => {
    const rendered = renderCard({
      ...view({ items: [{ ...item(1, 'Patch', false), sentAt: '2026-11-27T10:02:00.000Z' }] }),
      liveSessionOutOfReach: true,
    });
    expect(rendered).toContain('  [ ] 1. Patch (queued)');
  });

  it('lists the files on a step and on a note by their absolute paths', () => {
    const file = (name: string, mime: string, size: number): Attachment => ({
      id: 1,
      cardId: 12,
      noteId: null,
      planItemId: null,
      substepId: null,
      name,
      mime,
      size,
      storedName: `12/ab12-${name}`,
      path: `/home/u/.tabline/attachments/12/ab12-${name}`,
      createdAt: at,
      createdBy: 'user',
    });
    const rendered = renderCard(
      view({
        items: [
          {
            ...item(1, 'Match the mockup', false),
            attachments: [file('mockup.png', 'image/png', 240 * 1024)],
          },
        ],
        notes: [{ ...note(1, 'user', 'Logs'), attachments: [file('log.txt', 'text/plain', 900)] }],
      }),
    );
    expect(rendered).toContain(
      [
        '  [ ] 1. Match the mockup',
        '    attachment: /home/u/.tabline/attachments/12/ab12-mockup.png (image/png, 240 KB)',
      ].join('\n'),
    );
    expect(rendered).toContain(
      [
        '- note 1, 2026-11-27 10:00 UTC, you: Logs',
        '  attachment: /home/u/.tabline/attachments/12/ab12-log.txt (text/plain, 900 B)',
      ].join('\n'),
    );
  });

  it('shows only the latest notes when asked for recent ones, numbered as on the board', () => {
    const rendered = renderCard(view(), { recentNotes: 1 });
    expect(rendered).toContain(
      'Recent notes:\n- note 2, 2026-11-27 10:00 UTC, session 01234567: Patched cookie path',
    );
    expect(rendered).not.toContain('Check Safari');
  });

  it('numbers the live notes from the oldest, skipping a deleted one, before cutting to the recent ones', () => {
    const rendered = renderCard(
      view({
        notes: [
          note(4, 'user', 'Fourth'),
          note(1, 'user', 'First'),
          note(7, 'user', 'Seventh'),
          note(9, 'user', 'Ninth'),
        ],
      }),
      { recentNotes: 2 },
    );
    expect(rendered).toContain(
      [
        'Recent notes:',
        '- note 3, 2026-11-27 10:00 UTC, you: Seventh',
        '- note 4, 2026-11-27 10:00 UTC, you: Ninth',
      ].join('\n'),
    );
  });

  it('says so when the plan is empty', () => {
    expect(renderCard(view({ items: [], notes: [] }))).toContain('Plan: empty');
  });

  it('cuts a long card to the limit and says how to see the rest', () => {
    const long = view({ card: { ...view().card, description: 'x'.repeat(500) } });
    const rendered = renderCard(long, { maxLength: 200 });
    expect(rendered).toHaveLength(200);
    expect(rendered.endsWith(truncationMarker)).toBe(true);
  });

  it('shows only the working list and names the other lists with their open steps', () => {
    const bugs: PlanList = { id: 2, cardId: 12, name: 'Bugs', position: 1, working: true };
    const ideas: PlanList = { id: 3, cardId: 12, name: 'Ideas', position: 3, working: false };
    const rendered = renderCard(
      view({
        lists: [bugs, { ...main, position: 2, working: false }, ideas],
        items: [
          item(1, 'Reproduce', true),
          item(2, 'Patch', false),
          { ...item(1, 'Crash on save', false), id: 10, listId: 2 },
        ],
        notes: [],
      }),
    );
    expect(rendered).toContain(
      [
        'Plan, list Bugs (0/1 done):',
        '  [ ] 1. Crash on save',
        'Other lists: Main (1 open), Ideas (0 open); reach them with --list <name>',
      ].join('\n'),
    );
    expect(rendered).not.toContain('Reproduce');
  });

  it('says the working list is empty when other lists hold the steps', () => {
    const bugs: PlanList = { id: 2, cardId: 12, name: 'Bugs', position: 2, working: false };
    const rendered = renderCard(view({ lists: [main, bugs], items: [], notes: [] }));
    expect(rendered).toContain('Plan, list Main: empty\nOther lists: Bugs (0 open)');
  });
});
