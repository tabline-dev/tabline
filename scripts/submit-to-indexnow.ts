import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const indexNowEndpoint = 'https://api.indexnow.org/indexnow';
const indexNowKeyFile = /^([0-9a-f]{32})\.txt$/;
const acceptedAnswers: ReadonlySet<number> = new Set([200, 202]);
const userAgent = 'tabline-indexnow/1.0';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface SitemapSubmission {
  readonly siteFolder: string;
  readonly sitemapUrl: string;
  readonly fetch?: Fetch;
}

function keyServedFrom(siteFolder: string): string {
  const keys = readdirSync(siteFolder).flatMap((name) => indexNowKeyFile.exec(name)?.[1] ?? []);
  const [key] = keys;
  if (key === undefined || keys.length > 1) {
    throw new Error(`${siteFolder} has no IndexNow key, or more than one`);
  }
  return key;
}

function locationsIn(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].flatMap((match) => match[1] ?? []);
}

async function pagesOf(sitemapUrl: string, fetch: Fetch): Promise<string[]> {
  const answer = await fetch(sitemapUrl, { headers: { 'User-Agent': userAgent } });
  if (!answer.ok) throw new Error(`${sitemapUrl} answered ${String(answer.status)}`);
  const xml = await answer.text();
  const listed = locationsIn(xml);
  if (!xml.includes('<sitemapindex')) return listed;
  const nested = await Promise.all(listed.map((url) => pagesOf(url, fetch)));
  return nested.flat();
}

export async function submitSitemapToIndexNow(submission: SitemapSubmission): Promise<number> {
  const fetch = submission.fetch ?? globalThis.fetch;
  const key = keyServedFrom(submission.siteFolder);
  const host = new URL(submission.sitemapUrl).host;
  const urlList = await pagesOf(submission.sitemapUrl, fetch);
  const answer = await fetch(indexNowEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'User-Agent': userAgent },
    body: JSON.stringify({ host, key, keyLocation: `https://${host}/${key}.txt`, urlList }),
  });
  if (!acceptedAnswers.has(answer.status)) {
    throw new Error(`IndexNow answered ${String(answer.status)} for ${host}`);
  }
  return urlList.length;
}

if (import.meta.main) {
  const [siteFolder, sitemapUrl] = process.argv.slice(2);
  if (siteFolder === undefined || sitemapUrl === undefined) {
    throw new Error('Usage: node scripts/submit-to-indexnow.ts <site folder> <sitemap url>');
  }
  const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
  const submitted = await submitSitemapToIndexNow({
    siteFolder: join(repositoryRoot, siteFolder),
    sitemapUrl,
  });
  process.stdout.write(`IndexNow accepted ${String(submitted)} pages of ${sitemapUrl}\n`);
}
