import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { submitSitemapToIndexNow } from './submit-to-indexnow.ts';

const key = '0123456789abcdef0123456789abcdef';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function siteFolderWithKey(): string {
  const folder = mkdtempSync(join(tmpdir(), 'tabline-indexnow-'));
  folders.push(folder);
  writeFileSync(join(folder, `${key}.txt`), key);
  return folder;
}

interface Sent {
  readonly url: string;
  readonly body: unknown;
}

function fakeWeb(pages: Record<string, string>, answer = 200) {
  const sent: Sent[] = [];
  const fetch = (address: string, init?: RequestInit): Promise<Response> => {
    if (init?.method === 'POST') {
      sent.push({
        url: address,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
      });
      return Promise.resolve(new Response(null, { status: answer }));
    }
    const page = pages[address];
    return Promise.resolve(
      new Response(page ?? 'missing', { status: page === undefined ? 404 : 200 }),
    );
  };
  return { fetch, sent };
}

const sitemap = (...locs: string[]) =>
  `<urlset>${locs.map((loc) => `<url><loc>${loc}</loc></url>`).join('')}</urlset>`;

describe('submitting a deployed site to IndexNow', () => {
  it('sends every page of the sitemap with the key the site serves', async () => {
    const web = fakeWeb({
      'https://a.test/sitemap.xml': sitemap('https://a.test/', 'https://a.test/compare'),
    });
    const submitted = await submitSitemapToIndexNow({
      siteFolder: siteFolderWithKey(),
      sitemapUrl: 'https://a.test/sitemap.xml',
      fetch: web.fetch,
    });
    expect(submitted).toBe(2);
    expect(web.sent).toEqual([
      {
        url: 'https://api.indexnow.org/indexnow',
        body: {
          host: 'a.test',
          key,
          keyLocation: `https://a.test/${key}.txt`,
          urlList: ['https://a.test/', 'https://a.test/compare'],
        },
      },
    ]);
  });

  it('follows a sitemap index to the sitemaps it lists', async () => {
    const web = fakeWeb({
      'https://docs.a.test/sitemap-index.xml':
        '<sitemapindex><sitemap><loc>https://docs.a.test/sitemap-0.xml</loc></sitemap></sitemapindex>',
      'https://docs.a.test/sitemap-0.xml': sitemap(
        'https://docs.a.test/',
        'https://docs.a.test/install/',
      ),
    });
    await submitSitemapToIndexNow({
      siteFolder: siteFolderWithKey(),
      sitemapUrl: 'https://docs.a.test/sitemap-index.xml',
      fetch: web.fetch,
    });
    expect(web.sent[0]?.body).toMatchObject({
      host: 'docs.a.test',
      urlList: ['https://docs.a.test/', 'https://docs.a.test/install/'],
    });
  });

  it('fails when IndexNow refuses the submission', async () => {
    const web = fakeWeb({ 'https://a.test/sitemap.xml': sitemap('https://a.test/') }, 403);
    await expect(
      submitSitemapToIndexNow({
        siteFolder: siteFolderWithKey(),
        sitemapUrl: 'https://a.test/sitemap.xml',
        fetch: web.fetch,
      }),
    ).rejects.toThrow('IndexNow answered 403');
  });

  it('fails before sending anything when the site folder has no key', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'tabline-indexnow-'));
    folders.push(folder);
    const web = fakeWeb({ 'https://a.test/sitemap.xml': sitemap('https://a.test/') });
    await expect(
      submitSitemapToIndexNow({
        siteFolder: folder,
        sitemapUrl: 'https://a.test/sitemap.xml',
        fetch: web.fetch,
      }),
    ).rejects.toThrow('no IndexNow key');
    expect(web.sent).toEqual([]);
  });
});
