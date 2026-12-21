import { readFileSync, utimesSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  answerSessionQuestion,
  beatBoardHeartbeat,
  boardHeartbeatPath,
  getCardView,
  pauseSession,
  releaseSessionQuestion,
  type SessionQuestion,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { questionWaitMs } from '../src/hooks/question-on-card.ts';
import {
  createCardIn,
  hookInput,
  inDatabase,
  sendHook,
  sessionIn,
  startSessionOnCardIn,
} from './hook-fixtures.ts';
import { createSandbox, type RunningTabline, type Sandbox } from './sandbox.ts';

const fixture = 'pre-tool-use-ask-user-question';
const cacheQuestion = 'Which database should the cache use?';
const platformQuestion = 'Which platforms should it run on?';

function originalQuestions(): unknown {
  const recorded: unknown = JSON.parse(hookInput(fixture, {}));
  if (typeof recorded === 'object' && recorded !== null && 'tool_input' in recorded) {
    const toolInput: unknown = recorded.tool_input;
    if (typeof toolInput === 'object' && toolInput !== null && 'questions' in toolInput) {
      return toolInput.questions;
    }
  }
  throw new TypeError(`Fixture ${fixture} has no questions`);
}

function sessionOnCard(): Sandbox {
  const sandbox = createSandbox();
  createCardIn(sandbox, 'Pick a cache');
  startSessionOnCardIn(sandbox, 's1', 1);
  return sandbox;
}

function boardRunsIn(sandbox: Sandbox): void {
  beatBoardHeartbeat(sandbox.home, 4477);
}

function askInBackground(sandbox: Sandbox, env: NodeJS.ProcessEnv = {}): RunningTabline {
  return sandbox.start(['hook', 'pre-tool-use'], {
    stdin: hookInput(fixture, { session_id: 's1', cwd: sandbox.project }),
    env,
  });
}

async function questionShownOnCard(sandbox: Sandbox): Promise<SessionQuestion> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const question = inDatabase(sandbox, (db) => getCardView(db, 1).question);
    if (question !== null) return question;
    await sleep(25);
  }
  throw new Error('The question never reached the card');
}

function questionOnCard(sandbox: Sandbox): SessionQuestion | null {
  return inDatabase(sandbox, (db) => getCardView(db, 1).question);
}

describe('tabline hook pre-tool-use for AskUserQuestion', () => {
  it('prints nothing at once when the session has no card', () => {
    const sandbox = createSandbox();
    sendHook(sandbox, 'session-start', 'session-start-startup', 's1');
    boardRunsIn(sandbox);
    const result = sendHook(sandbox, 'pre-tool-use', fixture, 's1');
    expect(result).toMatchObject({ status: 0, stdout: '' });
  });

  it('prints nothing at once when the board is not running', () => {
    const sandbox = sessionOnCard();
    const result = sendHook(sandbox, 'pre-tool-use', fixture, 's1');
    expect(result).toMatchObject({ status: 0, stdout: '' });
    expect(questionOnCard(sandbox)).toBeNull();
  });

  it('prints nothing at once when the board stopped beating a while ago', () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const longAgo = new Date(Date.now() - 60_000);
    utimesSync(boardHeartbeatPath(sandbox.home), longAgo, longAgo);
    expect(sendHook(sandbox, 'pre-tool-use', fixture, 's1').stdout).toBe('');
  });

  it('never shows the question on the card without marking the session as asking', () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    inDatabase(sandbox, (db) => {
      db.exec(
        "CREATE TRIGGER refuse_asking BEFORE UPDATE OF state ON session WHEN NEW.state = 'asking' BEGIN SELECT RAISE(ABORT, 'asking refused'); END",
      );
    });
    expect(sendHook(sandbox, 'pre-tool-use', fixture, 's1')).toMatchObject({
      status: 0,
      stdout: '',
    });
    expect(questionOnCard(sandbox)).toBeNull();
    expect(sessionIn(sandbox, 's1').state).toBe('idle');
  });

  it('shows the questions on the card and marks the session as asking while it waits', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    const question = await questionShownOnCard(sandbox);
    expect(question.questions.map((entry) => entry.question)).toEqual([
      cacheQuestion,
      platformQuestion,
    ]);
    expect(question.questions[1]).toMatchObject({ header: 'Platforms', multiSelect: true });
    expect(sessionIn(sandbox, 's1')).toMatchObject({
      state: 'asking',
      askingMessage: cacheQuestion,
    });
    inDatabase(sandbox, (db) => {
      releaseSessionQuestion(db, 's1', question.id);
    });
    await asked.finished;
  });

  it('prints the allow decision with the original questions and the answers stored by the board', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    const question = await questionShownOnCard(sandbox);
    inDatabase(sandbox, (db) =>
      answerSessionQuestion(db, 's1', question.id, {
        [cacheQuestion]: 'SQLite',
        [platformQuestion]: 'Linux, macOS',
      }),
    );
    const result = await asked.finished;
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: {
          questions: originalQuestions(),
          answers: { [cacheQuestion]: 'SQLite', [platformQuestion]: 'Linux, macOS' },
        },
      },
    });
    expect(questionOnCard(sandbox)).toBeNull();
  });

  it('passes the answer written in the Other field as it is', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    const question = await questionShownOnCard(sandbox);
    inDatabase(sandbox, (db) =>
      answerSessionQuestion(db, 's1', question.id, {
        [cacheQuestion]: 'Postgres, since we already run it',
        [platformQuestion]: 'Linux',
      }),
    );
    const output: unknown = JSON.parse((await asked.finished).stdout);
    expect(output).toMatchObject({
      hookSpecificOutput: {
        updatedInput: { answers: { [cacheQuestion]: 'Postgres, since we already run it' } },
      },
    });
  });

  it('prints nothing and leaves the card when the user answers in the terminal', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    const question = await questionShownOnCard(sandbox);
    inDatabase(sandbox, (db) => {
      releaseSessionQuestion(db, 's1', question.id);
    });
    expect(await asked.finished).toMatchObject({ status: 0, stdout: '' });
    expect(questionOnCard(sandbox)).toBeNull();
  });

  it('prints nothing and leaves the card when nobody answers in time', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const result = await askInBackground(sandbox, { TABLINE_QUESTION_WAIT_MS: '300' }).finished;
    expect(result).toMatchObject({ status: 0, stdout: '' });
    expect(questionOnCard(sandbox)).toBeNull();
  });

  it('asks a paused session instead of denying the question', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    inDatabase(sandbox, (db) => pauseSession(db, 's1', 'manual', null));
    const asked = askInBackground(sandbox);
    const question = await questionShownOnCard(sandbox);
    inDatabase(sandbox, (db) =>
      answerSessionQuestion(db, 's1', question.id, {
        [cacheQuestion]: 'Redis',
        [platformQuestion]: 'Windows',
      }),
    );
    expect(JSON.parse((await asked.finished).stdout)).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'allow' },
    });
    expect(sessionIn(sandbox, 's1').state).toBe('paused');
  });

  it('takes the question off the card when the session ends', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    await questionShownOnCard(sandbox);
    sendHook(sandbox, 'session-end', 'session-end-prompt-input-exit', 's1');
    expect(await asked.finished).toMatchObject({ status: 0, stdout: '' });
    expect(questionOnCard(sandbox)).toBeNull();
  });

  it.each(['SIGTERM', 'SIGINT', 'SIGHUP'] as const)(
    'takes the question off the card when the waiting hook gets %s',
    async (signal) => {
      const sandbox = sessionOnCard();
      boardRunsIn(sandbox);
      const asked = askInBackground(sandbox);
      await questionShownOnCard(sandbox);
      asked.send(signal);
      expect(await asked.finished).toMatchObject({ status: 0, stdout: '' });
      expect(questionOnCard(sandbox)).toBeNull();
    },
  );

  it('takes the question off the card and prints nothing when the user sends a new prompt', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    await questionShownOnCard(sandbox);
    sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
    expect(questionOnCard(sandbox)).toBeNull();
    expect(await asked.finished).toMatchObject({ status: 0, stdout: '' });
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('takes the question off the card and ends asking when the session starts another tool', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    await questionShownOnCard(sandbox);
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1');
    expect(questionOnCard(sandbox)).toBeNull();
    expect(await asked.finished).toMatchObject({ status: 0, stdout: '' });
    expect(sessionIn(sandbox, 's1').state).toBe('working');
  });

  it('keeps the question on the card while a subagent of the session uses a tool', async () => {
    const sandbox = sessionOnCard();
    boardRunsIn(sandbox);
    const asked = askInBackground(sandbox);
    const question = await questionShownOnCard(sandbox);
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', {
      overrides: { agent_id: 'agent-1', agent_type: 'Explore' },
    });
    expect(questionOnCard(sandbox)?.id).toBe(question.id);
    expect(sessionIn(sandbox, 's1').state).toBe('asking');
    inDatabase(sandbox, (db) => {
      releaseSessionQuestion(db, 's1', question.id);
    });
    await asked.finished;
  });
});

function preToolUseMatchers(): string[] {
  const pluginHooks = fileURLToPath(new URL('../../../plugin/hooks/hooks.json', import.meta.url));
  const config: unknown = JSON.parse(readFileSync(pluginHooks, 'utf8'));
  const groups: unknown =
    typeof config === 'object' && config !== null && 'hooks' in config
      ? (config.hooks as Record<string, unknown>)['PreToolUse']
      : undefined;
  if (!Array.isArray(groups)) throw new TypeError('hooks.json has no PreToolUse groups');
  return groups.map((group: unknown) =>
    typeof group === 'object' && group !== null && 'matcher' in group ? String(group.matcher) : '',
  );
}

describe('the plugin hook for AskUserQuestion', () => {
  it.each([
    ['AskUserQuestion', 1],
    ['Bash', 1],
    ['AskUserQuestionLater', 1],
  ])('runs tabline once for %s, so the question is not stored twice', (tool, expected) => {
    const matching = preToolUseMatchers().filter((matcher) =>
      /^[\w\s,|-]*$/.test(matcher)
        ? matcher.split(/[|,]/).includes(tool)
        : new RegExp(matcher).test(tool),
    );
    expect(matching).toHaveLength(expected);
  });

  it('keeps the question on the board for twelve hours and says in the terminal where to answer it', () => {
    const pluginHooks = fileURLToPath(new URL('../../../plugin/hooks/hooks.json', import.meta.url));
    const config: unknown = JSON.parse(readFileSync(pluginHooks, 'utf8'));
    expect(questionWaitMs).toBeLessThan(43_200_000);
    expect(questionWaitMs).toBeGreaterThan(43_000_000);
    expect(config).toMatchObject({
      hooks: {
        PreToolUse: expect.arrayContaining([
          {
            matcher: 'AskUserQuestion',
            hooks: [
              {
                type: 'command',
                command: 'tabline hook pre-tool-use',
                timeout: 43_200,
                statusMessage: expect.stringContaining('on the Tabline board') as unknown,
              },
            ],
          },
        ]) as unknown,
      },
    });
  });
});

describe('tabline hook post-tool-use for AskUserQuestion', () => {
  it('keeps the answers given in the terminal on the card', () => {
    const sandbox = sessionOnCard();
    sendHook(sandbox, 'post-tool-use', fixture, 's1', {
      overrides: {
        hook_event_name: 'PostToolUse',
        tool_response: {
          questions: originalQuestions(),
          answers: { [cacheQuestion]: 'SQLite', [platformQuestion]: 'Linux, macOS' },
        },
      },
    });
    const past = inDatabase(sandbox, (db) => getCardView(db, 1).pastQuestions);
    expect(past.map((asked) => asked.exchanges)).toEqual([
      [
        { question: cacheQuestion, answer: 'SQLite' },
        { question: platformQuestion, answer: 'Linux, macOS' },
      ],
    ]);
  });
});
