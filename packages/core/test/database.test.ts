import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { attachmentsFolderOf, recordPendingAttachment } from '../src/attachments.ts';
import { getCardView } from '../src/card-view.ts';
import { createCard, getCard } from '../src/cards.ts';
import { ensureSchemaNotNewer, openDatabase } from '../src/database.ts';
import { devicePermissionsOf, fullAccess } from '../src/device-permissions.ts';
import { addDevice, listDevices } from '../src/devices.ts';
import { DatabaseNewerThanThisTabline } from '../src/errors.ts';
import { type HandoffKey, recordHandoff, takeHandoff } from '../src/handoff.ts';
import { listLaunchProfiles, sessionLaunchProfileId } from '../src/launch-profiles.ts';
import { schemaVersion, userVersion } from '../src/migrations.ts';
import { addNote, listNotes } from '../src/notes.ts';
import {
  addPlanItem,
  deletePlanItem,
  listPlanItems,
  planItemOfRequest,
  stepsOfList,
} from '../src/plan.ts';
import { addPlanList, listPlanLists, setWorkingList, workingListIdOf } from '../src/plan-lists.ts';
import { ensureProject } from '../src/projects.ts';
import { recordSessionFileChange } from '../src/session-files.ts';
import { sessionProxyChoice } from '../src/session-proxy.ts';
import { getSession, recordSession, setSessionState } from '../src/sessions.ts';
import {
  addTelegramBot,
  bindTelegramBot,
  reserveTelegramBot,
  telegramBotChatOpened,
  telegramBotGreeted,
} from '../src/telegram-bots.ts';
import { inTransaction } from '../src/transaction.ts';
import { openClosingDatabase, tempDatabase, tempDatabasePath } from './temp-database.ts';

const noTmux: HandoffKey = {
  processId: null,
  tmuxSocket: null,
  tmuxServerPid: null,
  tmuxTarget: null,
};

const withWaitingForYouState = `
  DROP TABLE session;
  CREATE TABLE session (
    id TEXT PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES project (id),
    card_id INTEGER REFERENCES card (id) ON DELETE SET NULL,
    tmux_target TEXT,
    state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('working', 'waiting_for_you', 'idle', 'paused', 'ended')),
    started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_message TEXT,
    tmux_socket TEXT,
    tmux_server_pid INTEGER,
    title TEXT,
    title_kind TEXT,
    claude_pid INTEGER,
    context_card_id INTEGER,
    paused_until TEXT,
    pause_reason TEXT CHECK (pause_reason IN ('usage', 'manual')),
    context_percent REAL,
    cost_usd REAL,
    usage_override_until TEXT,
    cwd TEXT
  );
  CREATE INDEX session_by_card ON session (card_id);
`;
const withoutOtherQuestionSteps = 'DROP TABLE step_question_other_step;';
const withoutStepQuestions = `${withoutOtherQuestionSteps} DROP TABLE step_question;`;
const withoutShareReminders = `${withoutStepQuestions} ALTER TABLE session_file DROP COLUMN share_reminded_at;`;
const withoutQuestionSteps = `${withoutShareReminders} DROP INDEX session_question_by_card; ALTER TABLE session_question DROP COLUMN plan_item_id; ALTER TABLE session_question DROP COLUMN card_id;`;
const withoutUnseenDone = `${withoutQuestionSteps} ALTER TABLE plan_item DROP COLUMN done_unseen;`;
const withoutSubstepFiles = `${withoutUnseenDone} DROP INDEX attachment_by_substep; ALTER TABLE attachment DROP COLUMN substep_id;`;
const withoutAgentCounts = `${withoutSubstepFiles} ALTER TABLE session DROP COLUMN running_agents;`;
const withoutCardEvents = `${withoutAgentCounts} DROP TABLE card_event;`;
const withoutSubsteps = `${withoutCardEvents} DROP TABLE substep;`;
const withoutStartInstructions = `${withoutSubsteps} ALTER TABLE session DROP COLUMN telegram_instructions_at_start;`;
const withoutBotNames = `${withoutStartInstructions} ALTER TABLE telegram_bot DROP COLUMN name;`;
const withoutWrittenIndex = `${withoutBotNames} DROP INDEX session_file_by_written_at;`;
const withoutFileWrites = `${withoutWrittenIndex} ALTER TABLE session_file DROP COLUMN written_at;`;
const withoutToolRuns = `${withoutFileWrites} DROP TABLE tool_run;`;
const withoutBotChats = `${withoutToolRuns} ALTER TABLE telegram_bot DROP COLUMN chat_opened_at;`;
const withoutBotGreetings = `${withoutBotChats} ALTER TABLE telegram_bot DROP COLUMN greeted_at;`;
const withoutRunStarts = `${withoutBotGreetings} ALTER TABLE session DROP COLUMN run_started_at; ALTER TABLE plan_item DROP COLUMN taken_at;`;
const withoutStepPauses = `${withoutRunStarts} ALTER TABLE plan_item DROP COLUMN paused_at;`;
const withoutLaunchProfiles = `
  ${withoutStepPauses}
  ALTER TABLE session DROP COLUMN launch_profile_id;
  DROP TABLE launch_profile;
`;
const withoutPlanLists = `
  ${withoutLaunchProfiles}
  DROP INDEX plan_item_by_list;
  DROP INDEX shown_plan_item_position;
  ALTER TABLE plan_item DROP COLUMN sent_at;
  ALTER TABLE plan_item DROP COLUMN list_id;
  CREATE UNIQUE INDEX shown_plan_item_position ON plan_item (card_id, position) WHERE deleted_at IS NULL;
  ALTER TABLE card DROP COLUMN working_list_id;
  DROP TABLE plan_list;
`;
const withoutDeviceStates = `${withoutPlanLists} ALTER TABLE device DROP COLUMN paired_at; ALTER TABLE device DROP COLUMN signed_out_at;`;
const withoutSessionFiles = `${withoutDeviceStates} DROP TABLE session_file;`;
const withoutSessionProxy = `${withoutSessionFiles} ALTER TABLE session DROP COLUMN proxy;`;
const withoutDevicePermissions = `
  ${withoutSessionProxy}
  DROP TABLE device_chosen_session;
  DROP TABLE device_folder;
  DROP TABLE device_permission;
  DROP TABLE device_created_session;
  DROP TABLE device_created_card;
`;
const withoutRequestIds = `
  ${withoutDevicePermissions}
  DROP INDEX plan_item_by_request;
  DROP INDEX note_by_request;
  ALTER TABLE plan_item DROP COLUMN request_id;
  ALTER TABLE note DROP COLUMN request_id;
`;
const attachmentTableOfVersion19 = `
  ${withoutRequestIds}
  ALTER TABLE session DROP COLUMN icon;
  DROP TABLE attachment;
  CREATE TABLE attachment (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    note_id INTEGER REFERENCES note (id) ON DELETE CASCADE,
    plan_item_id INTEGER REFERENCES plan_item (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    stored_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    created_by TEXT NOT NULL,
    CHECK (note_id IS NULL OR plan_item_id IS NULL)
  );
  CREATE INDEX attachment_by_card ON attachment (card_id);
  CREATE INDEX attachment_by_note ON attachment (note_id) WHERE note_id IS NOT NULL;
  CREATE INDEX attachment_by_plan_item ON attachment (plan_item_id) WHERE plan_item_id IS NOT NULL;
`;
const withoutSessionIcons = `${withoutRequestIds} ALTER TABLE session DROP COLUMN icon;`;
const withoutAttachments = `${withoutSessionIcons} DROP TABLE attachment;`;
const withoutStepEdits = `${withoutAttachments} ALTER TABLE plan_item DROP COLUMN edited_at; ALTER TABLE plan_item DROP COLUMN edited_by;`;
const withoutDevices = `${withoutStepEdits} DROP TABLE device;`;
const withoutTelegramBots = `${withoutDevices} DROP TABLE telegram_bot; DROP TABLE setting; ALTER TABLE session DROP COLUMN telegram_instructions; ALTER TABLE session DROP COLUMN telegram_declined;`;
const withoutSessionQuestions = `${withoutTelegramBots} DROP TABLE session_question;`;
const withoutSpaces = `${withoutSessionQuestions} DROP TABLE space_folder; DROP TABLE space;`;
const withoutClaudeArgs = 'ALTER TABLE session DROP COLUMN claude_args;';
const withoutSessionFolder = 'ALTER TABLE session DROP COLUMN cwd;';
const withoutUsageOverride = `${withoutSessionFolder} ALTER TABLE session DROP COLUMN usage_override_until;`;
const withoutPausing = `
  ${withoutUsageOverride}
  DROP TABLE usage_snapshot;
  ALTER TABLE card DROP COLUMN pause_at_percent;
  ALTER TABLE session DROP COLUMN paused_until;
  ALTER TABLE session DROP COLUMN pause_reason;
  ALTER TABLE session DROP COLUMN context_percent;
  ALTER TABLE session DROP COLUMN cost_usd;
`;
const withoutSending = `
  ${withoutPausing}
  ALTER TABLE plan_item DROP COLUMN started_at;
  ALTER TABLE plan_item DROP COLUMN added_by;
  ALTER TABLE plan_item DROP COLUMN awaiting_send;
  ALTER TABLE card DROP COLUMN auto_send;
`;
const withoutDeletion = `
  ${withoutSending}
  DROP TABLE plan_item;
  CREATE TABLE plan_item (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    done_by TEXT,
    UNIQUE (card_id, position)
  );
  ALTER TABLE note DROP COLUMN deleted_at;
`;
const withoutCardContext = `${withoutDeletion} ALTER TABLE session DROP COLUMN context_card_id;`;
const withoutSessionTitles = `${withoutCardContext} ALTER TABLE session DROP COLUMN title; ALTER TABLE session DROP COLUMN title_kind; ALTER TABLE session DROP COLUMN claude_pid;`;

function columnsOf(db: DatabaseSync, table: string): unknown[] {
  return db.prepare('SELECT * FROM pragma_table_info(?) ORDER BY cid').all(table);
}

function projectCount(db: DatabaseSync): unknown {
  return db.prepare('SELECT count(*) AS n FROM project').get()?.['n'];
}

describe('openDatabase', () => {
  it('creates missing directories and applies every migration', () => {
    const db = tempDatabase();
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row['name']);
    expect(tables).toEqual([
      'attachment',
      'card',
      'card_event',
      'device',
      'device_chosen_session',
      'device_created_card',
      'device_created_session',
      'device_folder',
      'device_permission',
      'launch_profile',
      'note',
      'plan_item',
      'plan_list',
      'project',
      'session',
      'session_file',
      'session_handoff',
      'session_question',
      'setting',
      'space',
      'space_folder',
      'sqlite_sequence',
      'step_question',
      'step_question_other_step',
      'substep',
      'telegram_bot',
      'tool_run',
      'usage_snapshot',
    ]);
    expect(userVersion(db)).toBe(schemaVersion);
  });

  it('keeps the database in WAL mode so several processes can write', () => {
    expect(tempDatabase().prepare('PRAGMA journal_mode').get()?.['journal_mode']).toBe('wal');
  });

  it('opens an already migrated database without failing', () => {
    const path = tempDatabasePath();
    openClosingDatabase(path).close();
    expect(userVersion(openClosingDatabase(path))).toBe(schemaVersion);
  });
});

describe('upgrading a database from before tmux sockets were recorded', () => {
  it('keeps its sessions with no socket and their state', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%3',
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    setSessionState(before, 's1', 'working');
    before.exec(
      `${withoutSpaces} ${withoutSessionTitles} DROP TABLE session_handoff; ALTER TABLE session DROP COLUMN tmux_server_pid; ALTER TABLE session DROP COLUMN tmux_socket; PRAGMA user_version = 1;`,
    );
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 's1')).toMatchObject({
      tmuxTarget: '%3',
      tmuxSocket: null,
      tmuxServerPid: null,
      state: 'working',
    });
  });
});

describe('upgrading a database from before tmux server pids were recorded', () => {
  it('keeps its sessions with a socket and no server pid', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: '%3',
      tmuxSocket: '/tmp/tmux-1000/default',
      tmuxServerPid: 42,
      cardIdHint: null,
    });
    before.exec(
      `${withoutSpaces} ${withoutSessionTitles} DROP TABLE session_handoff; ALTER TABLE session DROP COLUMN tmux_server_pid; PRAGMA user_version = 2;`,
    );
    before.close();
    expect(getSession(openClosingDatabase(path), 's1')).toMatchObject({
      tmuxTarget: '%3',
      tmuxSocket: '/tmp/tmux-1000/default',
      tmuxServerPid: null,
    });
  });
});

describe('upgrading a database from before session handoffs existed', () => {
  it('adds the handoff table and keeps its cards', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(
      `${withoutSpaces} ${withoutSessionTitles} DROP TABLE session_handoff; PRAGMA user_version = 3;`,
    );
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    recordHandoff(after, { ...noTmux, processId: 7 }, 1);
    expect(takeHandoff(after, { ...noTmux, processId: 7 }, 60)).toBe(1);
  });
});

describe('upgrading a database from before session titles and process ids existed', () => {
  it('adds the title, its kind and the Claude Code process id to its sessions', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutSpaces} ${withoutSessionTitles} PRAGMA user_version = 4;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 's1')).toMatchObject({
      title: null,
      titleKind: null,
      claudePid: null,
    });
  });
});

describe('upgrading a database from before the card context was tracked', () => {
  it('adds the card a session last had in its context, unknown for existing sessions', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutSpaces} ${withoutCardContext} PRAGMA user_version = 5;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 's1').contextCardId).toBeNull();
  });
});

describe('upgrading a database from before steps and notes could be deleted', () => {
  it('keeps every step and note shown and lets a step be deleted and replaced', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const card = createCard(before, {
      projectId: ensureProject(before, '/work/app').id,
      title: 'Old',
      createdBy: 'user',
    });
    before.exec(`
      ${withoutSpaces}
      ${withoutDeletion}
      INSERT INTO plan_item (card_id, position, text, done) VALUES (${String(card.id)}, 1, 'Reproduce', 1), (${String(card.id)}, 2, 'Patch', 0);
      INSERT INTO note (card_id, author, body) VALUES (${String(card.id)}, 'user', 'kept');
      PRAGMA user_version = 6;
    `);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(
      listPlanItems(after, card.id).map((item) => [item.position, item.text, item.done]),
    ).toEqual([
      [1, 'Reproduce', true],
      [2, 'Patch', false],
    ]);
    expect(listNotes(after, card.id).map((note) => note.body)).toEqual(['kept']);
    deletePlanItem(after, card.id, listPlanItems(after, card.id)[1]?.id ?? 0);
    expect(addPlanItem(after, card.id, 'Patch again').position).toBe(2);
  });
});

describe('upgrading a database from before steps could be sent to the session', () => {
  it('keeps its steps as added by the user, not started, on a card that sends nothing by itself', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const card = createCard(before, {
      projectId: ensureProject(before, '/work/app').id,
      title: 'Old',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    before.exec(`${withoutSending} ${withoutSpaces} PRAGMA user_version = 7;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getCard(after, card.id).autoSend).toBe(false);
    expect(listPlanItems(after, card.id)).toMatchObject([
      { text: 'Reproduce', startedAt: null, addedBy: 'user' },
    ]);
  });
});

describe('upgrading a database from before sessions could pause at a usage limit', () => {
  it('keeps its sessions in their order and state, with no pause and no threshold on its cards', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, { projectId: project.id, title: 'Old', createdBy: 'user' });
    for (const id of ['first', 'second']) {
      recordSession(before, {
        id,
        projectId: project.id,
        tmuxTarget: '%1',
        tmuxSocket: '/tmp/tmux-1/default',
        tmuxServerPid: 7,
        cardIdHint: card.id,
        claudePid: 42,
      });
    }
    setSessionState(before, 'second', 'working');
    before.exec(`${withoutPausing} ${withoutSpaces} PRAGMA user_version = 8;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getCard(after, card.id).pauseAtPercent).toBeNull();
    expect(getSession(after, 'second')).toMatchObject({
      state: 'working',
      cardId: card.id,
      tmuxTarget: '%1',
      claudePid: 42,
      pausedUntil: null,
      pauseReason: null,
    });
    expect(
      after
        .prepare('SELECT id FROM session ORDER BY rowid')
        .all()
        .map((row) => row['id']),
    ).toEqual(['first', 'second']);
  });
});

describe('upgrading a database from before a usage pause could be overridden', () => {
  it('keeps its paused sessions with no override', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 'held',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.prepare("UPDATE session SET state = 'paused', pause_reason = 'manual'").run();
    before.exec(`${withoutUsageOverride} ${withoutSpaces} PRAGMA user_version = 9;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 'held')).toMatchObject({ state: 'paused', pauseReason: 'manual' });
    expect(
      after.prepare('SELECT usage_override_until FROM session').get()?.['usage_override_until'],
    ).toBeNull();
  });
});

describe('upgrading a database from before sessions recorded their folder', () => {
  it('keeps its sessions, with no folder until they start again', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 'older',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutSessionFolder} ${withoutSpaces} PRAGMA user_version = 10;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 'older')).toMatchObject({ id: 'older', cwd: null });
  });
});

describe('upgrading a database from before sessions told asking from done', () => {
  function upgradedWithWaitingSession(): { path: string; cardId: number } {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
    });
    before.exec(`${withoutSpaces} ${withWaitingForYouState} PRAGMA user_version = 11;`);
    before
      .prepare(
        `INSERT INTO session (id, project_id, card_id, state, last_message, cwd, last_activity_at)
         VALUES ('asked', ?1, ?2, 'waiting_for_you', 'Which port?', '/work/app', '2026-11-30T10:00:00.000Z'),
                ('busy', ?1, NULL, 'working', NULL, NULL, '2026-11-30T11:00:00.000Z'),
                ('held', ?1, NULL, 'paused', NULL, NULL, '2026-11-30T12:00:00.000Z')`,
      )
      .run(project.id, card.id);
    before.close();
    return { path, cardId: card.id };
  }

  it('turns a session waiting for the user into one whose turn is done, keeping everything else', () => {
    const { path, cardId } = upgradedWithWaitingSession();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 'asked')).toMatchObject({
      state: 'done',
      cardId,
      lastMessage: 'Which port?',
      askingMessage: null,
      cwd: '/work/app',
      lastActivityAt: '2026-11-30T10:00:00.000Z',
    });
    expect(getSession(after, 'busy').state).toBe('working');
    expect(getSession(after, 'held').state).toBe('paused');
    expect(setSessionState(after, 'busy', 'asking').state).toBe('asking');
  });

  it('keeps the index of sessions by card and lets a deleted card leave its sessions', () => {
    const { path, cardId } = upgradedWithWaitingSession();
    const after = openClosingDatabase(path);
    expect(
      after
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'session_by_card'")
        .get(),
    ).toBeDefined();
    after.prepare('DELETE FROM card WHERE id = ?').run(cardId);
    expect(getSession(after, 'asked').cardId).toBeNull();
  });

  it('changes nothing when the upgraded database is opened again', () => {
    const { path } = upgradedWithWaitingSession();
    const schemaOf = (db: DatabaseSync) =>
      db.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all();
    const first = openClosingDatabase(path);
    const schema = schemaOf(first);
    first.close();
    const second = openClosingDatabase(path);
    expect(schemaOf(second)).toEqual(schema);
    expect(userVersion(second)).toBe(schemaVersion);
    expect(getSession(second, 'asked').state).toBe('done');
  });
});

describe('upgrading a database from before sessions kept their launch arguments', () => {
  it('keeps its sessions with no arguments known, and records them from then on', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const sighting = {
      id: 'older',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    };
    recordSession(before, { ...sighting, cwd: '/work/app' });
    before.exec(`${withoutClaudeArgs} ${withoutSpaces} PRAGMA user_version = 12;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(getSession(after, 'older')).toMatchObject({ cwd: '/work/app', claudeArgs: null });
    expect(
      recordSession(after, { ...sighting, claudeArgs: ['--channels', 'x'] }).claudeArgs,
    ).toEqual(['--channels', 'x']);
  });
});

describe('opening a database a newer tabline has upgraded', () => {
  it('refuses with a message that says to restart or update tabline, and leaves the file alone', () => {
    const path = tempDatabasePath();
    const newer = openClosingDatabase(path);
    newer.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    newer.close();
    expect(() => openDatabase(path)).toThrow(DatabaseNewerThanThisTabline);
    expect(() => openDatabase(path)).toThrow(
      'The database is newer than this Tabline; restart tabline board or run tabline update',
    );
    const reopened = new DatabaseSync(path);
    expect(userVersion(reopened)).toBe(schemaVersion + 1);
    reopened.close();
  });

  it('notices a newer schema on a database it already has open', () => {
    const db = tempDatabase();
    expect(() => {
      ensureSchemaNotNewer(db);
    }).not.toThrow();
    db.exec(`PRAGMA user_version = ${String(schemaVersion + 1)}`);
    expect(() => {
      ensureSchemaNotNewer(db);
    }).toThrow(DatabaseNewerThanThisTabline);
  });
});

describe('inTransaction', () => {
  it('rolls back every write when the work throws', () => {
    const db = tempDatabase();
    expect(() =>
      inTransaction(db, () => {
        db.exec("INSERT INTO project (path, name) VALUES ('/a', 'a')");
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(projectCount(db)).toBe(0);
  });

  it('joins an outer transaction instead of nesting', () => {
    const db = tempDatabase();
    inTransaction(db, () => {
      inTransaction(db, () => {
        db.exec("INSERT INTO project (path, name) VALUES ('/a', 'a')");
      });
    });
    expect(projectCount(db)).toBe(1);
  });
});

describe('upgrading a database from before spaces', () => {
  it('adds the space tables and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(`${withoutSpaces} PRAGMA user_version = 13;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT LIKE 'space%' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'card_event', 'substep', 'tool_run', 'launch_profile', 'card', 'plan_list', 'note', 'session', 'session_question', 'setting', 'telegram_bot', 'device', 'plan_item', 'attachment') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(
      after
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'space%'")
        .all()
        .map((row) => row['name']),
    ).toEqual(['space', 'space_folder']);
    expect(getCard(after, 1).title).toBe('Fix login');
  });
});

describe('upgrading a database from before session questions', () => {
  it('adds the session question table and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(`${withoutSessionQuestions} PRAGMA user_version = 14;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'card_event', 'substep', 'tool_run', 'launch_profile', 'card', 'plan_list', 'note', 'session', 'session_question', 'setting', 'telegram_bot', 'device', 'plan_item', 'attachment') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(
      after
        .prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'session_question' ORDER BY name")
        .all()
        .map((row) => row['name']),
    ).toEqual([
      'session_question',
      'session_question_by_card',
      'session_question_by_session',
      'sqlite_autoindex_session_question_1',
    ]);
    expect(getCard(after, 1).title).toBe('Fix login');
  });
});

describe('upgrading a database from before questions knew their step', () => {
  it('ties each question to the card of its session and to the step started before it', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce', 'Patch'],
    });
    before.exec(`${withoutQuestionSteps} PRAGMA user_version = ${String(schemaVersion - 6)};
      INSERT INTO session (id, project_id, card_id) VALUES ('s1', ${String(project.id)}, ${String(card.id)});
      INSERT INTO card_event (card_id, at, by, action, subject, text)
        VALUES (${String(card.id)}, '2026-12-15T09:00:00.000Z', 's1', 'started', 'step', 'Patch');
      INSERT INTO session_question (session_id, tool_use_id, questions, created_at, settled_at) VALUES
        ('s1', 't1', '[{"question":"Early?","options":[]}]', '2026-12-15T08:00:00.000Z', 'x'),
        ('s1', 't2', '[{"question":"Late?","options":[]}]', '2026-12-15T10:00:00.000Z', 'x');`);
    before.close();
    const view = getCardView(openClosingDatabase(path), card.id);
    const patch = view.items.find((item) => item.text === 'Patch');
    expect(view.pastQuestions.map((asked) => [asked.exchanges[0]?.question, asked.itemId])).toEqual(
      [
        ['Late?', patch?.id],
        ['Early?', null],
      ],
    );
  });
});

describe('upgrading a database from before Telegram bots', () => {
  it('adds the Telegram bot and setting tables, the session instructions column, and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(`${withoutTelegramBots} PRAGMA user_version = 15;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'substep', 'tool_run', 'launch_profile', 'card', 'plan_list', 'note', 'session', 'setting', 'telegram_bot', 'device', 'plan_item', 'attachment') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(
      after
        .prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'telegram_bot' ORDER BY name")
        .all()
        .map((row) => row['name']),
    ).toEqual([
      'sqlite_autoindex_telegram_bot_1',
      'sqlite_autoindex_telegram_bot_2',
      'telegram_bot',
      'telegram_bot_by_session',
    ]);
    expect(
      after
        .prepare(
          "SELECT name FROM pragma_table_info('session') WHERE name = 'telegram_instructions'",
        )
        .all(),
    ).toHaveLength(1);
    expect(
      after
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'setting'")
        .all(),
    ).toHaveLength(1);
    expect(getCard(after, 1).title).toBe('Fix login');
  });
});

describe('upgrading a database from before paired devices', () => {
  it('adds an empty device table and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(`${withoutDevices} PRAGMA user_version = 16;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'note', 'attachment', 'device', 'plan_item', 'session') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(after.prepare('SELECT * FROM device').all()).toEqual([]);
    expect(
      after
        .prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid')
        .all('device')
        .map((row) => row['name']),
    ).toEqual([
      'id',
      'name',
      'token_hash',
      'created_at',
      'last_seen_at',
      'revoked_at',
      'paired_at',
      'signed_out_at',
    ]);
    expect(getCard(after, 1).title).toBe('Fix login');
  });
});

describe('upgrading a database from before step rewording was recorded', () => {
  it('keeps every step with no rewording recorded and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    before.exec(`${withoutStepEdits} PRAGMA user_version = 17;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'note', 'attachment', 'plan_item', 'session', 'device') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(columnsOf(after, 'plan_item')).toEqual(columnsOf(tempDatabase(), 'plan_item'));
    expect(listPlanItems(after, card.id)).toMatchObject([
      { text: 'Reproduce', editedAt: null, editedBy: null },
    ]);
  });
});

describe('upgrading a database from before attachments', () => {
  it('adds an empty attachment table like a fresh one and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    before.exec(`${withoutAttachments} PRAGMA user_version = 18;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'note', 'plan_item', 'attachment', 'session', 'device') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    const fresh = tempDatabase();
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(columnsOf(after, 'attachment')).toEqual(columnsOf(fresh, 'attachment'));
    expect(columnsOf(after, 'plan_item')).toEqual(columnsOf(fresh, 'plan_item'));
    expect(after.prepare('SELECT * FROM attachment').all()).toEqual([]);
    expect(listPlanItems(after, card.id)).toMatchObject([{ text: 'Reproduce', attachments: [] }]);
  });
});

describe('upgrading a database whose attachment ids could be reused', () => {
  it('keeps every attachment and its file, matches a fresh table and never reuses an id removed later', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
    });
    before.exec(`${attachmentTableOfVersion19} PRAGMA user_version = 19;`);
    const record = (name: string) => {
      const storedName = `${String(card.id)}/0123456789abcdef-${name}`;
      const row = before
        .prepare(
          `INSERT INTO attachment (card_id, name, mime, size, stored_name, created_by)
           VALUES (?, ?, 'image/png', 4, ?, 'user') RETURNING id`,
        )
        .get(card.id, name, storedName);
      return { id: Number(row?.['id']), path: join(attachmentsFolderOf(before), storedName) };
    };
    const kept = record('kept.png');
    const noteId = before
      .prepare(
        "INSERT INTO note (card_id, author, body) VALUES (?, 'user', 'See this') RETURNING id",
      )
      .get(card.id)?.['id'];
    before.prepare('UPDATE attachment SET note_id = ? WHERE id = ?').run(Number(noteId), kept.id);
    const removed = record('removed.png');
    mkdirSync(dirname(kept.path), { recursive: true });
    writeFileSync(kept.path, 'png!');
    const rowsBefore = before.prepare('SELECT * FROM attachment ORDER BY id').all();
    const otherTables = before
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'note', 'plan_item', 'attachment', 'session', 'sqlite_sequence', 'device') ORDER BY name",
      )
      .all();
    before.close();
    const after = openClosingDatabase(path);
    const fresh = tempDatabase();
    const attachmentSchemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'attachment' ORDER BY name",
        )
        .all();
    expect(userVersion(after)).toBe(schemaVersion);
    expect(attachmentSchemaOf(after)).toEqual(attachmentSchemaOf(fresh));
    expect(columnsOf(after, 'attachment')).toEqual(columnsOf(fresh, 'attachment'));
    expect(
      after
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'note', 'plan_item', 'attachment', 'session', 'sqlite_sequence', 'device') ORDER BY name",
        )
        .all(),
    ).toEqual(otherTables);
    expect(after.prepare('SELECT * FROM attachment ORDER BY id').all()).toEqual(
      rowsBefore.map((row) => ({ ...row, substep_id: null })),
    );
    expect(listNotes(after, card.id)[0]?.attachments.map((attachment) => attachment.id)).toEqual([
      kept.id,
    ]);
    expect(listNotes(after, card.id)[0]?.attachments[0]?.path).toBe(kept.path);
    expect(readFileSync(kept.path, 'utf8')).toBe('png!');
    after.prepare('DELETE FROM attachment WHERE id = ?').run(removed.id);
    const next = recordPendingAttachment(after, {
      cardId: card.id,
      name: 'next.png',
      mime: 'image/png',
      size: 4,
      storedName: `${String(card.id)}/fedcba9876543210-next.png`,
      createdBy: 'user',
    });
    expect(next.id).toBeGreaterThan(removed.id);
  });
});

describe('upgrading a database from before session icons', () => {
  it('keeps every session with no icon, matches a fresh session table and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    setSessionState(before, 's1', 'working');
    before.exec(`${withoutSessionIcons} PRAGMA user_version = 20;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'session', 'plan_item', 'note', 'device') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(columnsOf(after, 'session')).toEqual(columnsOf(tempDatabase(), 'session'));
    expect(getSession(after, 's1')).toMatchObject({ state: 'working', icon: null });
  });
});

describe('upgrading a database from before request ids on steps and notes', () => {
  it('keeps every step and note with no request id, matches fresh tables and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const card = createCard(before, {
      projectId: ensureProject(before, '/work/app').id,
      title: 'Fix login',
      createdBy: 'user',
    });
    addPlanItem(before, card.id, 'Old step');
    addNote(before, card.id, 'user', 'Old note');
    before.exec(`${withoutRequestIds} PRAGMA user_version = 21;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name != 'session_file' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'session', 'plan_item', 'note', 'device') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    const fresh = tempDatabase();
    const tableSchemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name IN ('plan_item', 'note') ORDER BY name",
        )
        .all();
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(tableSchemaOf(after)).toEqual(tableSchemaOf(fresh));
    expect(columnsOf(after, 'plan_item')).toEqual(columnsOf(fresh, 'plan_item'));
    expect(columnsOf(after, 'note')).toEqual(columnsOf(fresh, 'note'));
    expect(listPlanItems(after, card.id).map((item) => item.text)).toEqual(['Old step']);
    expect(planItemOfRequest(after, card.id, 'r-1')).toBeNull();
    expect(listNotes(after, card.id).map((note) => note.body)).toEqual(['Old note']);
  });
});

describe('upgrading a database from before device permissions', () => {
  it('keeps every paired device with full access, adds tables like fresh ones and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const device = addDevice(before, { name: 'Phone', tokenHash: 'a'.repeat(64) });
    before.exec(`${withoutDevicePermissions} PRAGMA user_version = 22;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) != 'device_' AND tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'plan_item', 'session_file', 'session', 'device') ORDER BY name",
        )
        .all();
    const permissionSchemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE substr(tbl_name, 1, 7) = 'device_' ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(permissionSchemaOf(after)).toEqual(permissionSchemaOf(tempDatabase()));
    expect(devicePermissionsOf(after, device.id)).toEqual(fullAccess);
  });
});

describe('upgrading a database from before session proxies', () => {
  it('keeps every session following the board default, matches a fresh session table and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    recordSession(before, {
      id: 's1',
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutSessionProxy} PRAGMA user_version = 23;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'card', 'plan_list', 'plan_item', 'session', 'session_file', 'device') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(columnsOf(after, 'session')).toEqual(columnsOf(tempDatabase(), 'session'));
    expect(sessionProxyChoice(after, 's1')).toEqual({ kind: 'board-default' });
  });
});

describe('upgrading a database from before session files', () => {
  it('adds an empty session file table like a fresh one and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    before.exec(`${withoutSessionFiles} PRAGMA user_version = 24;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'telegram_bot', 'launch_profile', 'session', 'card', 'plan_list', 'plan_item', 'session_file', 'device') ORDER BY name",
        )
        .all();
    const fileTableOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'session_file' ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(fileTableOf(after)).toEqual(fileTableOf(tempDatabase()));
    expect(after.prepare('SELECT count(*) AS count FROM session_file').get()).toEqual({ count: 0 });
  });
});

describe('upgrading a database from before devices could sign out', () => {
  it('keeps every device paired when it was created and not signed out', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const device = addDevice(before, { name: 'Phone', tokenHash: 'a'.repeat(64) });
    before.exec(`${withoutDeviceStates} PRAGMA user_version = 25;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'session_file', 'telegram_bot', 'launch_profile', 'session', 'device', 'card', 'plan_list', 'plan_item') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(columnsOf(after, 'device')).toEqual(columnsOf(tempDatabase(), 'device'));
    expect(listDevices(after)).toEqual([
      { ...device, pairedAt: device.createdAt, signedOutAt: null },
    ]);
  });
});

describe('upgrading a database from before plan lists', () => {
  it('puts every step of a card into its working list Main with the same numbers', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const projectId = ensureProject(before, '/work/app').id;
    const card = createCard(before, { projectId, title: 'Fix', createdBy: 'user' });
    const empty = createCard(before, { projectId, title: 'Empty', createdBy: 'user' });
    addPlanItem(before, card.id, 'Reproduce');
    const gone = addPlanItem(before, card.id, 'Gone');
    addPlanItem(before, card.id, 'Patch');
    deletePlanItem(before, card.id, gone.id);
    before.exec(`${withoutPlanLists} PRAGMA user_version = 26;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'session_file', 'telegram_bot', 'launch_profile', 'session', 'plan_item', 'card', 'plan_list') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    const fresh = tempDatabase();
    const tableSchemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name IN ('plan_item', 'card', 'plan_list') ORDER BY name",
        )
        .all();
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(tableSchemaOf(after)).toEqual(tableSchemaOf(fresh));
    for (const cardId of [card.id, empty.id]) {
      expect(listPlanLists(after, cardId)).toMatchObject([{ name: 'Main', working: true }]);
    }
    const main = workingListIdOf(after, card.id);
    expect(stepsOfList(after, card.id, main).map((item) => [item.position, item.text])).toEqual([
      [1, 'Reproduce'],
      [2, 'Patch'],
    ]);
    expect(addPlanItem(after, card.id, 'Ship').position).toBe(3);
    expect(
      after.prepare('SELECT count(*) AS orphans FROM plan_item WHERE list_id IS NULL').get(),
    ).toEqual({ orphans: 0 });
  });
});

describe('upgrading a database from before launch profiles', () => {
  it('keeps every session on the Default profile, matches fresh tables and leaves every other table as it was', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    recordSession(before, {
      id: 's1',
      projectId: ensureProject(before, '/work/app').id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutLaunchProfiles} PRAGMA user_version = 27;`);
    const schemaOf = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT type, name, sql FROM sqlite_master WHERE tbl_name NOT IN ('step_question', 'step_question_other_step', 'session_question', 'card_event', 'attachment', 'substep', 'tool_run', 'session_file', 'telegram_bot', 'session', 'launch_profile', 'plan_item') ORDER BY name",
        )
        .all();
    const otherTables = schemaOf(before);
    before.close();
    const after = openClosingDatabase(path);
    const fresh = tempDatabase();
    expect(userVersion(after)).toBe(schemaVersion);
    expect(schemaOf(after)).toEqual(otherTables);
    expect(columnsOf(after, 'session')).toEqual(columnsOf(fresh, 'session'));
    expect(columnsOf(after, 'launch_profile')).toEqual(columnsOf(fresh, 'launch_profile'));
    expect(listLaunchProfiles(after)).toEqual([]);
    expect(sessionLaunchProfileId(after, 's1')).toBeNull();
  });
});

describe('upgrading a database from before step pauses', () => {
  it('leaves every step unpaused and matches the fresh plan_item table', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const card = createCard(before, {
      projectId: ensureProject(before, '/work/app').id,
      title: 'Fix login',
      createdBy: 'user',
      items: ['Reproduce', 'Patch'],
    });
    before.exec(`${withoutStepPauses} PRAGMA user_version = 28;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'plan_item')).toEqual(columnsOf(tempDatabase(), 'plan_item'));
    expect(listPlanItems(after, card.id).map((item) => item.pausedAt)).toEqual([null, null]);
  });
});

describe('upgrading a database from before session runs were recorded', () => {
  it('counts the current run of every session from its start, leaves every step untaken and matches the fresh tables', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const projectId = ensureProject(before, '/work/app').id;
    recordSession(before, {
      id: 's1',
      projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutRunStarts} PRAGMA user_version = 29;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'session')).toEqual(columnsOf(tempDatabase(), 'session'));
    expect(columnsOf(after, 'plan_item')).toEqual(columnsOf(tempDatabase(), 'plan_item'));
    const session = getSession(after, 's1');
    expect(session.runStartedAt).toBe(session.startedAt);
    expect(
      after.prepare('SELECT count(*) AS taken FROM plan_item WHERE taken_at IS NOT NULL').get(),
    ).toEqual({ taken: 0 });
  });
});

describe('upgrading a database from before bots greeted their sessions', () => {
  it('counts every bot already given out as having greeted and every spare bot as not', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    recordSession(before, {
      id: 's1',
      projectId: ensureProject(before, '/work/app').id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const bound = addTelegramBot(before, {
      telegramBotId: '7000000001',
      username: 'a',
      token: 't',
    });
    bindTelegramBot(before, bound.telegramBotId, 's1');
    const reserved = addTelegramBot(before, {
      telegramBotId: '7000000002',
      username: 'b',
      token: 't',
    });
    reserveTelegramBot(before, reserved.id, 'tabline-launch');
    const spare = addTelegramBot(before, {
      telegramBotId: '7000000003',
      username: 'c',
      token: 't',
    });
    before.exec(`${withoutBotGreetings} PRAGMA user_version = 30;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'telegram_bot')).toEqual(columnsOf(tempDatabase(), 'telegram_bot'));
    expect([bound, reserved, spare].map((bot) => telegramBotGreeted(after, bot.id))).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe('upgrading a database from before the board opened bot chats', () => {
  it('counts the chat of every bot as not opened yet', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const bot = addTelegramBot(before, { telegramBotId: '7000000001', username: 'a', token: 't' });
    before.exec(`${withoutBotChats} PRAGMA user_version = 31;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'telegram_bot')).toEqual(columnsOf(tempDatabase(), 'telegram_bot'));
    expect(telegramBotChatOpened(after, bot.id)).toBe(false);
  });
});

describe('upgrading a database from before tool runs were timed', () => {
  it('adds an empty tool run table like a fresh one', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    before.exec(`${withoutToolRuns} PRAGMA user_version = 32;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'tool_run')).toEqual(columnsOf(tempDatabase(), 'tool_run'));
    expect(after.prepare('SELECT count(*) AS runs FROM tool_run').get()).toEqual({ runs: 0 });
  });
});

describe('upgrading a database from before session files were indexed by their write', () => {
  it('adds the index a fresh database has', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    before.exec(`${withoutWrittenIndex} PRAGMA user_version = 34;`);
    before.close();
    const after = openClosingDatabase(path);
    const indexes = (db: DatabaseSync) =>
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'session_file' ORDER BY name",
        )
        .all();
    expect(userVersion(after)).toBe(schemaVersion);
    expect(indexes(after)).toEqual(indexes(tempDatabase()));
    expect(indexes(after).map((row) => row['name'])).toContain('session_file_by_written_at');
  });
});

describe('upgrading a database from before bots kept their names', () => {
  it('keeps every bot with no known name and matches a fresh table', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    addTelegramBot(before, { telegramBotId: '7000000001', username: 'a', token: 't' });
    before.exec(`${withoutBotNames} PRAGMA user_version = 35;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'telegram_bot')).toEqual(columnsOf(tempDatabase(), 'telegram_bot'));
    expect(after.prepare('SELECT username, name FROM telegram_bot').all()).toEqual([
      { username: 'a', name: null },
    ]);
  });
});

describe('upgrading a database from before sessions kept the instructions they started with', () => {
  it('keeps every session with no known start instructions and matches a fresh table', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    recordSession(before, {
      id: 's1',
      projectId: ensureProject(before, '/work/app').id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    before.exec(`${withoutStartInstructions} PRAGMA user_version = 36;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'session')).toEqual(columnsOf(tempDatabase(), 'session'));
    expect(after.prepare('SELECT telegram_instructions_at_start FROM session').all()).toEqual([
      { telegram_instructions_at_start: null },
    ]);
  });
});

describe('upgrading a database from before write tools were told from shell changes', () => {
  it('keeps every session file as written by no tool and matches a fresh table', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const sessionId = 'upgraded-session';
    recordSession(before, {
      id: sessionId,
      projectId: ensureProject(before, '/work/app').id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    recordSessionFileChange(before, sessionId, '/work/app/a.md');
    before.exec(`${withoutFileWrites} PRAGMA user_version = 33;`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(columnsOf(after, 'session_file')).toEqual(columnsOf(tempDatabase(), 'session_file'));
    expect(after.prepare('SELECT path, written_at FROM session_file').all()).toEqual([
      { path: '/work/app/a.md', written_at: null },
    ]);
  });
});

describe('opening a database an older board wrote to after plan lists came', () => {
  function olderBoardWrites(path: string) {
    const db = new DatabaseSync(path);
    const projectId = column(db, 'SELECT id FROM project');
    const cardId = column(db, 'SELECT id FROM card');
    const insertStep = db.prepare(
      `INSERT INTO plan_item (card_id, position, text)
       VALUES (?, (SELECT coalesce(max(position), 0) + 1 FROM plan_item WHERE card_id = ? AND deleted_at IS NULL), ?)`,
    );
    insertStep.run(cardId, cardId, 'Older one');
    insertStep.run(cardId, cardId, 'Older two');
    const older = db
      .prepare(
        "INSERT INTO card (project_id, title, created_by) VALUES (?, 'Older card', 'user') RETURNING id",
      )
      .get(projectId);
    const olderCardId = Number(older?.['id']);
    insertStep.run(olderCardId, olderCardId, 'Lonely');
    db.close();
    return { cardId, olderCardId };
  }

  function column(db: DatabaseSync, sql: string): number {
    return Number(Object.values(db.prepare(sql).get() ?? {})[0]);
  }

  it('puts steps without a list at the end of the working list, numbered on from it', () => {
    const path = tempDatabasePath();
    const first = openClosingDatabase(path);
    const card = createCard(first, {
      projectId: ensureProject(first, '/work/app').id,
      title: 'Fix',
      createdBy: 'user',
      items: ['Reproduce'],
    });
    const bugs = addPlanList(first, card.id, 'Bugs');
    addPlanItem(first, card.id, 'Crash', 'user', { listId: bugs.id });
    addPlanItem(first, card.id, 'Typo', 'user', { listId: bugs.id });
    setWorkingList(first, card.id, bugs.id);
    first.close();
    const { olderCardId } = olderBoardWrites(path);
    const after = openClosingDatabase(path);
    expect(stepsOfList(after, card.id, bugs.id).map((item) => [item.position, item.text])).toEqual([
      [1, 'Crash'],
      [2, 'Typo'],
      [3, 'Older one'],
      [4, 'Older two'],
    ]);
    expect(listPlanLists(after, olderCardId)).toMatchObject([{ name: 'Main', working: true }]);
    expect(listPlanItems(after, olderCardId).map((item) => [item.position, item.text])).toEqual([
      [1, 'Lonely'],
    ]);
  });
});

describe('the plan step index', () => {
  it('finds the steps of a card by list and number', () => {
    expect(
      tempDatabase()
        .prepare("SELECT sql FROM sqlite_master WHERE name = 'plan_item_by_list'")
        .get(),
    ).toEqual({ sql: 'CREATE INDEX plan_item_by_list ON plan_item (card_id, list_id, position)' });
  });
});

describe('upgrading a database from before step questions', () => {
  it('adds the step question table and keeps the cards', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    createCard(before, { projectId: project.id, title: 'Fix login', createdBy: 'user' });
    before.exec(`${withoutStepQuestions} PRAGMA user_version = ${String(schemaVersion - 4)};`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(
      after
        .prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'step_question' ORDER BY name")
        .all()
        .map((row) => row['name']),
    ).toEqual(['step_question', 'step_question_by_card', 'step_question_by_session']);
    expect(getCard(after, 1).title).toBe('Fix login');
  });
});

describe('upgrading a database from before question threads', () => {
  it('lets step questions name the thread they follow and keeps the earlier questions', () => {
    const path = tempDatabasePath();
    const before = openClosingDatabase(path);
    const project = ensureProject(before, '/work/app');
    const card = createCard(before, {
      projectId: project.id,
      title: 'Fix login',
      createdBy: 'user',
    });
    before.exec(`${withoutOtherQuestionSteps} ALTER TABLE step_question DROP COLUMN substep_id;
      ALTER TABLE step_question DROP COLUMN thread_id;
      PRAGMA user_version = ${String(schemaVersion - 3)};
      INSERT INTO step_question (card_id, session_id, question, prompt) VALUES (${String(card.id)}, 's1', 'Why?', 'p');`);
    before.close();
    const after = openClosingDatabase(path);
    expect(userVersion(after)).toBe(schemaVersion);
    expect(
      after.prepare('SELECT question, thread_id, substep_id FROM step_question').all(),
    ).toEqual([{ question: 'Why?', thread_id: null, substep_id: null }]);
  });
});
