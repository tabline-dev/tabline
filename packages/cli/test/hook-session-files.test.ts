import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sessionFilesOf } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { inDatabase, sendHook } from './hook-fixtures.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

function startedSession(sandbox: Sandbox): void {
  sendHook(sandbox, 'user-prompt-submit', 'user-prompt-submit', 's1');
}

function toolUse(sandbox: Sandbox, toolName: string, toolInput: Record<string, unknown>) {
  return sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', {
    overrides: { tool_name: toolName, tool_input: toolInput },
  });
}

function writeFile(path: string, content = 'x'): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
}

function writeOldFile(path: string): string {
  writeFile(path);
  const lastYear = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  utimesSync(path, lastYear, lastYear);
  return path;
}

function bashRun(
  sandbox: Sandbox,
  command: string,
  run: () => void,
  overrides: Record<string, unknown> = {},
) {
  const call = {
    tool_name: 'Bash',
    tool_input: { command, description: 'Run' },
    tool_use_id: 'toolu_bash',
    ...overrides,
  };
  expect(sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { overrides: call }).status).toBe(
    0,
  );
  run();
  return sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', { overrides: call });
}

function recordedPaths(sandbox: Sandbox): string[] {
  return inDatabase(sandbox, (db) => sessionFilesOf(db, 's1').map((file) => file.path));
}

describe('files a session writes', () => {
  it('records the file of every Write, Edit, MultiEdit and NotebookEdit once', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const report = join(sandbox.project, 'report.md');
    const notebook = join(sandbox.project, 'analysis.ipynb');
    expect(toolUse(sandbox, 'Write', { file_path: report, content: 'x' }).status).toBe(0);
    toolUse(sandbox, 'Edit', { file_path: report, old_string: 'x', new_string: 'y' });
    toolUse(sandbox, 'MultiEdit', { file_path: join(sandbox.project, 'b.ts'), edits: [] });
    toolUse(sandbox, 'NotebookEdit', { notebook_path: notebook, new_source: '' });
    expect(recordedPaths(sandbox).sort()).toEqual(
      [report, join(sandbox.project, 'b.ts'), notebook].sort(),
    );
  });

  it('resolves a relative path against the folder the session works in', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    toolUse(sandbox, 'Write', { file_path: 'docs/out.md', content: 'x' });
    expect(recordedPaths(sandbox)).toEqual([join(sandbox.project, 'docs', 'out.md')]);
  });

  it('ignores other tools and files inside the tracker home', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    toolUse(sandbox, 'Bash', { command: 'touch made-by-bash.txt' });
    toolUse(sandbox, 'Read', { file_path: join(sandbox.project, 'read.md') });
    toolUse(sandbox, 'Write', { file_path: join(sandbox.home, 'attachments', '3', 'a.png') });
    toolUse(sandbox, 'Write', { file_path: join(sandbox.home, 'tracker.db') });
    expect(recordedPaths(sandbox)).toEqual([]);
  });

  it('ignores a write tool whose input names no file', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    expect(toolUse(sandbox, 'Write', { content: 'x' }).status).toBe(0);
    expect(recordedPaths(sandbox)).toEqual([]);
  });

  it('records a file a subagent writes under the session that started the subagent', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const written = join(sandbox.project, 'scratch', 'notes.md');
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', {
      overrides: {
        tool_name: 'Write',
        tool_input: { file_path: written, content: 'x' },
        agent_id: 'a1b2c3d4',
        agent_type: 'general-purpose',
      },
    });
    expect(recordedPaths(sandbox)).toEqual([written]);
  });
});

describe('files a shell command creates', () => {
  it('records files a heredoc and cp create anywhere in the project', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const drawn = join(sandbox.project, 'art', 'diagram.svg');
    const copied = join(sandbox.project, 'docs', 'img', 'copy.svg');
    const result = bashRun(
      sandbox,
      "cat > art/diagram.svg <<'EOF'\n<svg/>\nEOF\ncp art/diagram.svg docs/img/copy.svg",
      () => {
        writeFile(drawn, '<svg/>');
        writeFile(copied, '<svg/>');
      },
    );
    expect(result.status).toBe(0);
    expect(recordedPaths(sandbox).sort()).toEqual([drawn, copied].sort());
  });

  it('records files outside the project that the command names as its output', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const scratch = join(sandbox.root, 'scratch');
    const copied = join(scratch, 'copy.svg');
    const redirected = join(scratch, 'out.txt');
    const teed = join(scratch, 'log.txt');
    const downloaded = join(scratch, 'page.html');
    const intoFolder = join(scratch, 'folder', 'diagram.svg');
    const unnamed = join(scratch, 'unnamed.txt');
    mkdirSync(join(scratch, 'folder'), { recursive: true });
    bashRun(
      sandbox,
      [
        `cp diagram.svg "${copied}"`,
        `echo hi >> ${redirected}`,
        `ls | tee -a '${teed}'`,
        `curl -s -o ${downloaded} https://example.com`,
        `cp -r art/diagram.svg ${join(scratch, 'folder')}`,
      ].join(' && '),
      () => {
        [copied, redirected, teed, downloaded, intoFolder, unnamed].forEach((path) => {
          writeFile(path);
        });
      },
    );
    expect(recordedPaths(sandbox).sort()).toEqual(
      [copied, redirected, teed, downloaded, intoFolder].sort(),
    );
  });

  it('skips node_modules, build output, git internals and ignored folders', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    writeFile(join(sandbox.project, '.gitignore'), 'cache/\n');
    const kept = join(sandbox.project, 'src', 'made.ts');
    bashRun(sandbox, 'npm install && npm run build', () => {
      writeFile(join(sandbox.project, 'node_modules', 'left-pad', 'index.js'));
      writeFile(join(sandbox.project, 'dist', 'main.js'));
      writeFile(join(sandbox.project, 'cache', 'blob.bin'));
      writeFile(join(sandbox.project, '.git', 'made-by-git'));
      writeFile(kept);
    });
    expect(recordedPaths(sandbox)).toEqual([kept]);
  });

  it('walks a folder that is not a git repository and skips node_modules there too', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const plain = join(sandbox.root, 'plain');
    const kept = join(plain, 'out', 'chart.svg');
    bashRun(
      sandbox,
      'node draw.js',
      () => {
        writeFile(join(plain, 'node_modules', 'dep', 'index.js'));
        writeFile(kept);
      },
      { cwd: plain },
    );
    expect(recordedPaths(sandbox)).toEqual([kept]);
  });

  it('leaves out files that were last changed before the command started', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const scratch = join(sandbox.root, 'scratch');
    writeOldFile(join(sandbox.project, 'old.md'));
    writeOldFile(join(scratch, 'old.txt'));
    const fresh = join(sandbox.project, 'fresh.md');
    bashRun(sandbox, `cat ${join(scratch, 'old.txt')} > fresh.md`, () => {
      writeFile(fresh);
    });
    expect(recordedPaths(sandbox)).toEqual([fresh]);
  });

  it('records at most fifty files of one command', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    bashRun(sandbox, 'node generate.js', () => {
      Array.from({ length: 60 }, (_, index) => index).forEach((index) => {
        writeFile(join(sandbox.project, 'generated', `file-${String(index)}.txt`));
      });
    });
    expect(recordedPaths(sandbox)).toHaveLength(50);
  });

  it('leaves out files the tracker writes in its own home', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const attachment = join(sandbox.home, 'attachments', '3', 'a.png');
    bashRun(sandbox, `cp a.png ${attachment}`, () => {
      writeFile(attachment);
    });
    expect(recordedPaths(sandbox)).toEqual([]);
  });

  it('uses the duration Claude Code reports when the start of the command was not seen', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const made = writeFile(join(sandbox.project, 'made.txt'));
    sendHook(sandbox, 'post-tool-use', 'post-tool-use', 's1', {
      overrides: {
        tool_name: 'Bash',
        tool_input: { command: 'touch made.txt' },
        tool_use_id: 'toolu_unseen',
        duration_ms: 60_000,
      },
    });
    expect(recordedPaths(sandbox)).toEqual([made]);
  });

  it('records files of a command that failed after creating them', () => {
    const sandbox = createSandbox();
    startedSession(sandbox);
    const call = {
      tool_name: 'Bash',
      tool_input: { command: 'node build.js' },
      tool_use_id: 'toolu_failed',
    };
    sendHook(sandbox, 'pre-tool-use', 'pre-tool-use', 's1', { overrides: call });
    const made = writeFile(join(sandbox.project, 'partial.txt'));
    sendHook(sandbox, 'post-tool-use-failure', 'post-tool-use-failure', 's1', { overrides: call });
    expect(recordedPaths(sandbox)).toEqual([made]);
  });
});
