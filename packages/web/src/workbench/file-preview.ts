export type FilePreviewKind = 'text' | 'image' | 'pdf' | 'docx' | 'none';

export const largestReadablePreviewBytes = 2 * 1024 * 1024;

const textExtensions = new Set([
  'txt',
  'md',
  'markdown',
  'json',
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
  'html',
  'htm',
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
  'csv',
  'tsv',
  'diff',
  'patch',
  'gitignore',
  'dockerignore',
  'editorconfig',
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
  if (textExtensions.has(extension) || textFileNames.has(name.toLowerCase())) return 'text';
  return 'none';
}

export function previewKindOf(name: string, size: number | null): FilePreviewKind {
  const kind = kindByName(name);
  const readsWhole = kind === 'text' || kind === 'docx';
  if (readsWhole && (size ?? 0) > largestReadablePreviewBytes) return 'none';
  return kind;
}

export function blobTypeOf(name: string): string {
  const extension = extensionOf(name);
  if (extension === 'pdf') return 'application/pdf';
  return imageTypes[extension] ?? 'text/plain';
}
