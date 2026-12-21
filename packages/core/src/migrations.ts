import type { DatabaseSync } from 'node:sqlite';
import { integer } from './columns.ts';
import { nowSql } from './sql.ts';
import { inTransaction } from './transaction.ts';

const migrations: readonly string[] = [
  `
  CREATE TABLE project (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL
  );

  CREATE TABLE card (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES project (id),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'backlog' CHECK (status IN ('backlog', 'in_progress', 'done')),
    created_by TEXT NOT NULL CHECK (created_by IN ('user', 'agent')),
    created_at TEXT NOT NULL DEFAULT (${nowSql}),
    updated_at TEXT NOT NULL DEFAULT (${nowSql})
  );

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

  CREATE TABLE note (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${nowSql})
  );

  CREATE TABLE session (
    id TEXT PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES project (id),
    card_id INTEGER REFERENCES card (id) ON DELETE SET NULL,
    tmux_target TEXT,
    state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('working', 'waiting_for_you', 'idle', 'ended')),
    started_at TEXT NOT NULL DEFAULT (${nowSql}),
    last_activity_at TEXT NOT NULL DEFAULT (${nowSql}),
    last_message TEXT
  );

  CREATE INDEX session_by_card ON session (card_id);
  `,
  `
  ALTER TABLE session ADD COLUMN tmux_socket TEXT;
  `,
  `
  ALTER TABLE session ADD COLUMN tmux_server_pid INTEGER;
  `,
  `
  CREATE TABLE session_handoff (
    id INTEGER PRIMARY KEY,
    claude_pid INTEGER,
    tmux_socket TEXT,
    tmux_server_pid INTEGER,
    tmux_target TEXT,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (${nowSql})
  );
  `,
  `
  ALTER TABLE session ADD COLUMN title TEXT;
  ALTER TABLE session ADD COLUMN title_kind TEXT;
  ALTER TABLE session ADD COLUMN claude_pid INTEGER;
  `,
  `
  ALTER TABLE session ADD COLUMN context_card_id INTEGER;
  `,
  `
  CREATE TABLE plan_item_with_deletion (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    done_by TEXT,
    deleted_at TEXT
  );
  INSERT INTO plan_item_with_deletion (id, card_id, position, text, done, done_at, done_by)
    SELECT id, card_id, position, text, done, done_at, done_by FROM plan_item;
  DROP TABLE plan_item;
  ALTER TABLE plan_item_with_deletion RENAME TO plan_item;
  CREATE UNIQUE INDEX shown_plan_item_position ON plan_item (card_id, position) WHERE deleted_at IS NULL;

  ALTER TABLE note ADD COLUMN deleted_at TEXT;
  `,
  `
  ALTER TABLE plan_item ADD COLUMN started_at TEXT;
  ALTER TABLE plan_item ADD COLUMN added_by TEXT NOT NULL DEFAULT 'user';
  ALTER TABLE plan_item ADD COLUMN awaiting_send INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE card ADD COLUMN auto_send INTEGER NOT NULL DEFAULT 0;
  `,
  `
  CREATE TABLE session_with_pause (
    id TEXT PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES project (id),
    card_id INTEGER REFERENCES card (id) ON DELETE SET NULL,
    tmux_target TEXT,
    state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('working', 'waiting_for_you', 'idle', 'paused', 'ended')),
    started_at TEXT NOT NULL DEFAULT (${nowSql}),
    last_activity_at TEXT NOT NULL DEFAULT (${nowSql}),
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
    cost_usd REAL
  );
  INSERT INTO session_with_pause (rowid, id, project_id, card_id, tmux_target, state, started_at, last_activity_at, last_message, tmux_socket, tmux_server_pid, title, title_kind, claude_pid, context_card_id)
    SELECT rowid, id, project_id, card_id, tmux_target, state, started_at, last_activity_at, last_message, tmux_socket, tmux_server_pid, title, title_kind, claude_pid, context_card_id FROM session;
  DROP TABLE session;
  ALTER TABLE session_with_pause RENAME TO session;
  CREATE INDEX session_by_card ON session (card_id);

  ALTER TABLE card ADD COLUMN pause_at_percent INTEGER CHECK (pause_at_percent BETWEEN 50 AND 100);

  CREATE TABLE usage_snapshot (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    five_hour_percent REAL,
    five_hour_resets_at TEXT,
    seven_day_percent REAL,
    seven_day_resets_at TEXT,
    observed_at TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE session ADD COLUMN usage_override_until TEXT;
  `,
  `
  ALTER TABLE session ADD COLUMN cwd TEXT;
  `,
  `
  CREATE TABLE session_asking_or_done (
    id TEXT PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES project (id),
    card_id INTEGER REFERENCES card (id) ON DELETE SET NULL,
    tmux_target TEXT,
    state TEXT NOT NULL DEFAULT 'idle' CHECK (state IN ('working', 'asking', 'done', 'idle', 'paused', 'ended')),
    started_at TEXT NOT NULL DEFAULT (${nowSql}),
    last_activity_at TEXT NOT NULL DEFAULT (${nowSql}),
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
    cwd TEXT,
    asking_message TEXT
  );
  INSERT INTO session_asking_or_done (rowid, id, project_id, card_id, tmux_target, state, started_at, last_activity_at, last_message, tmux_socket, tmux_server_pid, title, title_kind, claude_pid, context_card_id, paused_until, pause_reason, context_percent, cost_usd, usage_override_until, cwd)
    SELECT rowid, id, project_id, card_id, tmux_target,
      CASE WHEN state = 'waiting_for_you' THEN 'done' ELSE state END,
      started_at, last_activity_at, last_message, tmux_socket, tmux_server_pid, title, title_kind, claude_pid, context_card_id, paused_until, pause_reason, context_percent, cost_usd, usage_override_until, cwd
    FROM session;
  DROP TABLE session;
  ALTER TABLE session_asking_or_done RENAME TO session;
  CREATE INDEX session_by_card ON session (card_id);
  `,
  `
  ALTER TABLE session ADD COLUMN claude_args TEXT;
  `,
  `
  CREATE TABLE space (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (${nowSql})
  );

  CREATE TABLE space_folder (
    space_id INTEGER NOT NULL REFERENCES space (id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    UNIQUE (space_id, path)
  );
  `,
  `
  CREATE TABLE session_question (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL,
    tool_use_id TEXT NOT NULL UNIQUE,
    questions TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${nowSql}),
    answers TEXT,
    released_at TEXT,
    settled_at TEXT
  );
  CREATE INDEX session_question_by_session ON session_question (session_id);
  `,
  `
  CREATE TABLE telegram_bot (
    id INTEGER PRIMARY KEY,
    telegram_bot_id TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL,
    session_id TEXT REFERENCES session (id) ON DELETE SET NULL,
    reserved_for TEXT,
    reserved_at TEXT,
    applied_name TEXT,
    applied_description TEXT,
    applied_about TEXT,
    applied_userpic TEXT,
    applied_commands TEXT,
    created_at TEXT NOT NULL DEFAULT (${nowSql}),
    released_at TEXT
  );
  CREATE UNIQUE INDEX telegram_bot_by_session ON telegram_bot (session_id) WHERE session_id IS NOT NULL;
  CREATE TABLE setting (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  ALTER TABLE session ADD COLUMN telegram_instructions TEXT;
  ALTER TABLE session ADD COLUMN telegram_declined INTEGER NOT NULL DEFAULT 0;
  `,
  `
  CREATE TABLE device (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (${nowSql}),
    last_seen_at TEXT,
    revoked_at TEXT
  );
  `,
  `
  ALTER TABLE plan_item ADD COLUMN edited_at TEXT;
  ALTER TABLE plan_item ADD COLUMN edited_by TEXT;
  `,
  `
  CREATE TABLE attachment (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    note_id INTEGER REFERENCES note (id) ON DELETE CASCADE,
    plan_item_id INTEGER REFERENCES plan_item (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    stored_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${nowSql}),
    created_by TEXT NOT NULL,
    CHECK (note_id IS NULL OR plan_item_id IS NULL)
  );
  CREATE INDEX attachment_by_card ON attachment (card_id);
  CREATE INDEX attachment_by_note ON attachment (note_id) WHERE note_id IS NOT NULL;
  CREATE INDEX attachment_by_plan_item ON attachment (plan_item_id) WHERE plan_item_id IS NOT NULL;
  `,
  `
  ALTER TABLE attachment RENAME TO attachment_with_reusable_ids;
  CREATE TABLE attachment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    note_id INTEGER REFERENCES note (id) ON DELETE CASCADE,
    plan_item_id INTEGER REFERENCES plan_item (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    stored_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${nowSql}),
    created_by TEXT NOT NULL,
    CHECK (note_id IS NULL OR plan_item_id IS NULL)
  );
  INSERT INTO attachment
    (id, card_id, note_id, plan_item_id, name, mime, size, stored_name, created_at, created_by)
    SELECT id, card_id, note_id, plan_item_id, name, mime, size, stored_name, created_at, created_by
    FROM attachment_with_reusable_ids;
  DROP TABLE attachment_with_reusable_ids;
  CREATE INDEX attachment_by_card ON attachment (card_id);
  CREATE INDEX attachment_by_note ON attachment (note_id) WHERE note_id IS NOT NULL;
  CREATE INDEX attachment_by_plan_item ON attachment (plan_item_id) WHERE plan_item_id IS NOT NULL;
  `,
  `
  ALTER TABLE session ADD COLUMN icon TEXT;
  `,
  `
  ALTER TABLE plan_item ADD COLUMN request_id TEXT;
  ALTER TABLE note ADD COLUMN request_id TEXT;
  CREATE UNIQUE INDEX plan_item_by_request ON plan_item (card_id, request_id)
    WHERE request_id IS NOT NULL;
  CREATE UNIQUE INDEX note_by_request ON note (card_id, request_id)
    WHERE request_id IS NOT NULL;
  `,
  `
  CREATE TABLE device_permission (
    device_id INTEGER PRIMARY KEY REFERENCES device (id) ON DELETE CASCADE,
    sees TEXT NOT NULL CHECK (sees IN ('own', 'selected')),
    can_create_sessions INTEGER NOT NULL CHECK (can_create_sessions IN (0, 1)),
    session_limit INTEGER CHECK (session_limit IS NULL OR session_limit > 0)
  );
  CREATE TABLE device_folder (
    device_id INTEGER NOT NULL REFERENCES device_permission (device_id) ON DELETE CASCADE,
    folder TEXT NOT NULL,
    PRIMARY KEY (device_id, folder)
  );
  CREATE TABLE device_chosen_session (
    device_id INTEGER NOT NULL REFERENCES device_permission (device_id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES session (id) ON DELETE CASCADE,
    PRIMARY KEY (device_id, session_id)
  );
  CREATE TABLE device_created_card (
    card_id INTEGER PRIMARY KEY REFERENCES card (id) ON DELETE CASCADE,
    device_id INTEGER NOT NULL REFERENCES device (id)
  );
  CREATE INDEX device_created_card_by_device ON device_created_card (device_id);
  CREATE TABLE device_created_session (
    session_id TEXT PRIMARY KEY REFERENCES session (id) ON DELETE CASCADE,
    device_id INTEGER NOT NULL REFERENCES device (id)
  );
  CREATE INDEX device_created_session_by_device ON device_created_session (device_id);
  `,
  `
  ALTER TABLE session ADD COLUMN proxy TEXT;
  `,
  `
  CREATE TABLE session_file (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES session (id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    title TEXT,
    offered_at TEXT,
    first_seen_at TEXT NOT NULL DEFAULT (${nowSql}),
    last_changed_at TEXT NOT NULL DEFAULT (${nowSql}),
    UNIQUE (session_id, path)
  );
  `,
  `
  ALTER TABLE device ADD COLUMN paired_at TEXT;
  ALTER TABLE device ADD COLUMN signed_out_at TEXT;
  UPDATE device SET paired_at = created_at;
  `,
  `
  CREATE TABLE plan_list (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${nowSql})
  );
  CREATE INDEX plan_list_by_card ON plan_list (card_id);
  INSERT INTO plan_list (card_id, name, position, created_at)
    SELECT id, 'Main', 1, created_at FROM card ORDER BY id;
  ALTER TABLE card ADD COLUMN working_list_id INTEGER;
  UPDATE card SET working_list_id = (SELECT id FROM plan_list WHERE plan_list.card_id = card.id);
  ALTER TABLE plan_item ADD COLUMN list_id INTEGER;
  UPDATE plan_item SET list_id = (SELECT working_list_id FROM card WHERE card.id = plan_item.card_id);
  DROP INDEX shown_plan_item_position;
  CREATE UNIQUE INDEX shown_plan_item_position ON plan_item (list_id, position) WHERE deleted_at IS NULL;
  CREATE INDEX plan_item_by_list ON plan_item (card_id, list_id, position);
  ALTER TABLE plan_item ADD COLUMN sent_at TEXT;
  `,
  `
  CREATE TABLE launch_profile (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    command TEXT NOT NULL,
    env TEXT NOT NULL DEFAULT '{}',
    args TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (${nowSql})
  );
  ALTER TABLE session ADD COLUMN launch_profile_id INTEGER;
  `,
  `
  ALTER TABLE plan_item ADD COLUMN paused_at TEXT;
  `,
  `
  ALTER TABLE session ADD COLUMN run_started_at TEXT;
  ALTER TABLE plan_item ADD COLUMN taken_at TEXT;
  `,
  `
  ALTER TABLE telegram_bot ADD COLUMN greeted_at TEXT;
  UPDATE telegram_bot SET greeted_at = ${nowSql}
  WHERE session_id IS NOT NULL OR reserved_for IS NOT NULL;
  `,
  `
  ALTER TABLE telegram_bot ADD COLUMN chat_opened_at TEXT;
  `,
  `
  CREATE TABLE tool_run (
    session_id TEXT NOT NULL REFERENCES session (id) ON DELETE CASCADE,
    tool_use_id TEXT NOT NULL,
    started_at_ms INTEGER NOT NULL,
    PRIMARY KEY (session_id, tool_use_id)
  );
  `,
  `
  ALTER TABLE session_file ADD COLUMN written_at TEXT;
  `,
  `
  CREATE INDEX session_file_by_written_at ON session_file (written_at);
  `,
  `
  ALTER TABLE telegram_bot ADD COLUMN name TEXT;
  `,
  `
  ALTER TABLE session ADD COLUMN telegram_instructions_at_start TEXT;
  `,
  `
  CREATE TABLE substep (
    id INTEGER PRIMARY KEY,
    plan_item_id INTEGER NOT NULL REFERENCES plan_item (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    text TEXT NOT NULL,
    done_at TEXT,
    done_by TEXT,
    added_by TEXT NOT NULL,
    edited_at TEXT,
    edited_by TEXT,
    deleted_at TEXT,
    request_id TEXT
  );
  CREATE INDEX substep_by_step ON substep (plan_item_id, position);
  `,
  `
  CREATE TABLE card_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    at TEXT NOT NULL DEFAULT (${nowSql}),
    by TEXT NOT NULL,
    action TEXT NOT NULL,
    subject TEXT NOT NULL,
    text TEXT NOT NULL,
    place TEXT,
    list TEXT,
    before TEXT
  );
  CREATE INDEX card_event_by_card ON card_event (card_id, id);
  `,
  `
  ALTER TABLE session ADD COLUMN running_agents INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE attachment ADD COLUMN substep_id INTEGER REFERENCES substep (id) ON DELETE CASCADE;
  CREATE INDEX attachment_by_substep ON attachment (substep_id) WHERE substep_id IS NOT NULL;
  `,
  `
  ALTER TABLE plan_item ADD COLUMN done_unseen INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE session_question ADD COLUMN card_id INTEGER REFERENCES card (id) ON DELETE CASCADE;
  ALTER TABLE session_question ADD COLUMN plan_item_id INTEGER REFERENCES plan_item (id) ON DELETE SET NULL;
  CREATE INDEX session_question_by_card ON session_question (card_id, id);
  UPDATE session_question
    SET card_id = (SELECT session.card_id FROM session WHERE session.id = session_question.session_id);
  UPDATE session_question SET plan_item_id = (
    SELECT plan_item.id FROM card_event
      JOIN plan_item ON plan_item.card_id = card_event.card_id AND plan_item.text = card_event.text
    WHERE card_event.card_id = session_question.card_id
      AND card_event.subject = 'step' AND card_event.action = 'started'
      AND card_event.at <= session_question.created_at
      AND (plan_item.done_at IS NULL OR plan_item.done_at >= session_question.created_at)
    ORDER BY card_event.id DESC, plan_item.id DESC LIMIT 1);
  `,
  `
  ALTER TABLE session_file ADD COLUMN share_reminded_at TEXT;
  `,
  `
  CREATE TABLE step_question (
    id INTEGER PRIMARY KEY,
    card_id INTEGER NOT NULL REFERENCES card (id) ON DELETE CASCADE,
    plan_item_id INTEGER REFERENCES plan_item (id) ON DELETE SET NULL,
    session_id TEXT NOT NULL,
    question TEXT NOT NULL,
    prompt TEXT NOT NULL,
    asked_at TEXT NOT NULL DEFAULT (${nowSql}),
    received_at TEXT,
    answer TEXT,
    answered_at TEXT
  );
  CREATE INDEX step_question_by_card ON step_question (card_id, id);
  CREATE INDEX step_question_by_session ON step_question (session_id) WHERE answer IS NULL;
  `,
  `
  ALTER TABLE step_question ADD COLUMN thread_id INTEGER REFERENCES step_question (id) ON DELETE CASCADE;
  `,
  `
  CREATE TABLE step_question_other_step (
    question_id INTEGER NOT NULL REFERENCES step_question (id) ON DELETE CASCADE,
    plan_item_id INTEGER NOT NULL REFERENCES plan_item (id) ON DELETE CASCADE,
    PRIMARY KEY (question_id, plan_item_id)
  ) WITHOUT ROWID;
  `,
  `
  ALTER TABLE step_question ADD COLUMN substep_id INTEGER REFERENCES substep (id) ON DELETE SET NULL;
  `,
];

export const schemaVersion = migrations.length;

export function userVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get();
  return row === undefined ? 0 : integer(row, 'user_version');
}

export function migrate(db: DatabaseSync): void {
  if (userVersion(db) >= schemaVersion) return;
  inTransaction(db, () => {
    migrations.slice(userVersion(db)).forEach((sql) => {
      db.exec(sql);
    });
    db.exec(`PRAGMA user_version = ${String(schemaVersion)}`);
  });
}
