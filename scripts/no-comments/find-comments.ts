import ts from 'typescript';

export interface ForbiddenComment {
  readonly line: number;
  readonly column: number;
  readonly text: string;
}

const allowedDirectives: readonly RegExp[] = [
  /^\/\/\s*@ts-expect-error\b/,
  /^\/\/\s*eslint-(disable|enable)(-next-line|-line)?\b/,
  /^\/\*\s*eslint-(disable|enable)\b/,
  /^\/\/\s*biome-ignore(-all|-start|-end)?\b/,
  /^\/\/\/\s*<reference\s/,
  /^#!/,
];

export function findForbiddenComments(fileName: string, sourceText: string): ForbiddenComment[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(fileName),
  );
  const seen = new Set<number>();
  const found: ForbiddenComment[] = [];

  const record = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      const text = sourceText.slice(range.pos, range.end);
      if (isAllowedDirective(text)) continue;
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(range.pos);
      found.push({ line: line + 1, column: character + 1, text });
    }
  };

  const visit = (node: ts.Node): void => {
    if (isJsDocNode(node)) return;
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
      record(ts.getLeadingCommentRanges(sourceText, node.getFullStart()));
      record(ts.getTrailingCommentRanges(sourceText, node.end));
    }
    children.forEach(visit);
  };

  visit(sourceFile);
  return found.sort((a, b) => a.line - b.line || a.column - b.column);
}

function isAllowedDirective(text: string): boolean {
  return !text.includes(' -- ') && allowedDirectives.some((pattern) => pattern.test(text));
}

function isJsDocNode(node: ts.Node): boolean {
  return node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;
}

function scriptKindOf(fileName: string): ts.ScriptKind {
  if (fileName.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (fileName.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(fileName)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}
