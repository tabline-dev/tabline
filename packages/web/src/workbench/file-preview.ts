export type RenderedTextKind = 'markdown' | 'html' | 'table' | 'json';
export type FilePreviewKind = 'text' | RenderedTextKind | 'image' | 'pdf' | 'docx' | 'none';

export const largestReadablePreviewBytes = 2 * 1024 * 1024;

const textExtensions = new Set([
  'txt',
  'jsonl',
  'ts',
  'tsx',
  'mts',
  'cts',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'swift',
  'php',
  'sql',
  'css',
  'scss',
  'xml',
  'svelte',
  'vue',
  'yml',
  'yaml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'sh',
  'bash',
  'zsh',
  'fish',
  'log',
  'diff',
  'patch',
  'gitignore',
  'dockerignore',
  'editorconfig',
]);

const renderedKinds: ReadonlyMap<string, RenderedTextKind> = new Map([
  ['md', 'markdown'],
  ['markdown', 'markdown'],
  ['html', 'html'],
  ['htm', 'html'],
  ['csv', 'table'],
  ['tsv', 'table'],
  ['json', 'json'],
]);

const textFileNames = new Set(['makefile', 'dockerfile', 'license', 'readme', 'procfile']);

const imageTypes: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

function kindByName(name: string): FilePreviewKind {
  const extension = extensionOf(name);
  if (extension in imageTypes) return 'image';
  if (extension === 'pdf') return 'pdf';
  if (extension === 'docx') return 'docx';
  const rendered = renderedKinds.get(extension);
  if (rendered !== undefined) return rendered;
  if (textExtensions.has(extension) || textFileNames.has(name.toLowerCase())) return 'text';
  return 'none';
}

export function previewKindOf(name: string, size: number | null): FilePreviewKind {
  const kind = kindByName(name);
  const readsWhole = kind !== 'image' && kind !== 'pdf';
  if (readsWhole && (size ?? 0) > largestReadablePreviewBytes) return 'none';
  return kind;
}

export function formattedJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function usesScripts(html: string): boolean {
  return /<script[\s>]/i.test(html);
}

export function blobTypeOf(name: string): string {
  const extension = extensionOf(name);
  if (extension === 'pdf') return 'application/pdf';
  return imageTypes[extension] ?? 'text/plain';
}
