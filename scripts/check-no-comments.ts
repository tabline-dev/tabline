import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { findForbiddenComments } from './no-comments/find-comments.ts';

const sourceFile = /\.(ts|tsx|js|jsx|mjs|cjs)$/;

const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter((file) => sourceFile.test(file) && existsSync(file));

const findings = files.flatMap((file) =>
  findForbiddenComments(file, readFileSync(file, 'utf8')).map(
    (comment) => `${file}:${String(comment.line)}:${String(comment.column)} ${comment.text}`,
  ),
);

if (findings.length > 0) {
  process.stderr.write(`Comments are not allowed in source code:\n${findings.join('\n')}\n`);
  process.exitCode = 1;
}
