import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..');
const docsContent = join(repo, 'docs-site/src/content/docs');

function docPages(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return docPages(path);
    return /\.mdx?$/.test(entry.name) ? [relative(docsContent, path).replace(/\.mdx?$/, '')] : [];
  });
}

function landingStructuredData(): unknown {
  const page = readFileSync(join(repo, 'site/index.html'), 'utf8');
  const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page);
  if (block?.[1] === undefined) throw new Error('The landing has no structured data');
  return JSON.parse(block[1]);
}

function visibleQuestions(): string[] {
  const page = readFileSync(join(repo, 'site/index.html'), 'utf8');
  return [...page.matchAll(/<details[^>]*><summary>(.*?)<\/summary>/g)].map(
    (match) => match[1] ?? '',
  );
}

describe('what search engines and language models find about Tabline', () => {
  it('lists every documentation page in the docs llms.txt', () => {
    const index = readFileSync(join(repo, 'docs-site/public/llms.txt'), 'utf8');
    const missing = docPages(docsContent)
      .filter((page) => page !== 'index')
      .filter((page) => !index.includes(`https://docs.tabline.tech/${page}/)`));
    expect(missing).toEqual([]);
  });

  it('gives the landing structured data with the same questions its FAQ shows', () => {
    const data = landingStructuredData();
    const asked = JSON.stringify(data).match(/"name":"[^"]*\?"/g) ?? [];
    expect(asked.map((name) => name.slice(8, -1))).toEqual(visibleQuestions());
  });
});
