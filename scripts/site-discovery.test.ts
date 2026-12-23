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

const problemTablineSolves =
  "Without a plan outside the session, you either paste every task into the terminal at once, with no order, priorities or tracking, or keep each session's plan in your head. Then there is no telling how far each session has got or what is still left to do. Tabline keeps the plan apart from the session, on a board, and both of you run it: you add, reorder and send steps from the board, while the session writes its own steps and checks off each one it finishes. So you always see how far every session has got and what is left.";

function indexNowKeys(folder: string): string[] {
  return readdirSync(join(repo, folder)).filter((name) => /^[0-9a-f]{32}\.txt$/.test(name));
}

describe('what search engines and language models find about Tabline', () => {
  it('serves the same IndexNow key, named after itself, on the landing and the docs', () => {
    const landing = indexNowKeys('site');
    expect(landing).toHaveLength(1);
    expect(indexNowKeys('docs-site/public')).toEqual(landing);
    const name = landing[0] ?? '';
    expect(readFileSync(join(repo, 'site', name), 'utf8')).toBe(name.replace('.txt', ''));
  });

  it('lists every landing page in its sitemap and llms.txt', () => {
    const sitemap = readFileSync(join(repo, 'site/sitemap.xml'), 'utf8');
    const index = readFileSync(join(repo, 'site/llms.txt'), 'utf8');
    const pages = readdirSync(join(repo, 'site'))
      .filter(
        (name) => name.endsWith('.html') && name !== '404.html' && !name.startsWith('yandex_'),
      )
      .map((name) =>
        name === 'index.html'
          ? 'https://tabline.tech/'
          : `https://tabline.tech/${name.replace('.html', '')}`,
      );
    expect(pages.filter((page) => !sitemap.includes(`<loc>${page}</loc>`))).toEqual([]);
    expect(pages.filter((page) => !index.includes(`(${page})`))).toEqual([]);
  });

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

  it('states the problem Tabline solves and how, in the same words on the landing, the README, the docs home and llms.txt', () => {
    const places = [
      'site/index.html',
      'README.md',
      'docs-site/src/content/docs/index.mdx',
      'site/llms.txt',
    ];
    const silent = places.filter(
      (place) => !readFileSync(join(repo, place), 'utf8').includes(problemTablineSolves),
    );
    expect(silent).toEqual([]);
  });
});
