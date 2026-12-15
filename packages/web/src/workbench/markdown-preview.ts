import { sanitizedDocumentFragment } from './document-html.ts';

const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function withFrontMatterAsCode(text: string): string {
  return text.replace(frontMatter, (_, fields: string) => `\`\`\`yaml\n${fields}\n\`\`\`\n\n`);
}

export async function markdownPreviewOf(text: string): Promise<DocumentFragment> {
  const { Marked } = await import('marked');
  const marked = new Marked({
    gfm: true,
    renderer: { checkbox: ({ checked }) => (checked ? '☑' : '☐') },
  });
  const html = await marked.parse(withFrontMatterAsCode(text));
  return sanitizedDocumentFragment(html, { keepsWebLinks: true });
}
