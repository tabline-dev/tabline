import { describe, expect, it } from 'vitest';
import { findForbiddenComments } from './find-comments.ts';

const textsIn = (fileName: string, source: string): string[] =>
  findForbiddenComments(fileName, source).map((comment) => comment.text);

describe('findForbiddenComments', () => {
  it('reports a line comment with its 1-based position', () => {
    expect(findForbiddenComments('a.ts', 'const a = 1;\n// why\nconst b = 2;\n')).toEqual([
      { line: 2, column: 1, text: '// why' },
    ]);
  });

  it('reports a comment that trails code on the same line', () => {
    expect(findForbiddenComments('a.ts', 'const a = 1; // why\n')).toEqual([
      { line: 1, column: 14, text: '// why' },
    ]);
  });

  it('reports block comments and JSDoc', () => {
    expect(textsIn('a.ts', '/** Docs */\nexport const a = /* note */ 1;\n')).toEqual([
      '/** Docs */',
      '/* note */',
    ]);
  });

  it('reports a comment inside an empty block', () => {
    expect(textsIn('a.ts', 'function f() {\n  // later\n}\n')).toEqual(['// later']);
  });

  it('reports a comment inside a JSX expression', () => {
    expect(textsIn('a.tsx', 'const e = <div>{/* hidden */}</div>;\n')).toEqual(['/* hidden */']);
  });

  it('reports a comment at the very end of the file', () => {
    expect(textsIn('a.ts', 'const a = 1;\n// end\n')).toEqual(['// end']);
  });

  it('ignores comment-like text inside strings and templates', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the template literal is test input
    expect(textsIn('a.ts', "const s = '// no';\nconst t = `/* no */ ${s}`;\n")).toEqual([]);
  });

  it('ignores a shebang', () => {
    expect(textsIn('a.ts', '#!/usr/bin/env node\nconst a = 1;\n')).toEqual([]);
  });

  it.each([
    '// @ts-expect-error',
    '// eslint-disable-next-line no-console',
    '/* eslint-disable */',
    '// biome-ignore lint/suspicious/noExplicitAny: legacy api',
    '/// <reference types="node" />',
  ])('allows the bare directive %s', (directive) => {
    expect(textsIn('a.ts', `${directive}\nconst a = 1;\n`)).toEqual([]);
  });

  it('rejects a directive that carries a justification', () => {
    expect(
      textsIn('a.ts', '// eslint-disable-next-line no-console -- debugging\nconst a = 1;\n'),
    ).toEqual(['// eslint-disable-next-line no-console -- debugging']);
  });
});
