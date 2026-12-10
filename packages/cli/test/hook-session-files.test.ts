import { join } from 'node:path';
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
});
