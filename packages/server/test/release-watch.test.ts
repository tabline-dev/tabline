import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { npmLatestRelease, startReleaseWatch } from '../src/release-watch.ts';
import { startTestServer, type TestServer } from './harness.ts';

const servers: Server[] = [];
const boards: TestServer[] = [];

afterEach(async () => {
  await Promise.all(boards.splice(0).map((board) => board.close()));
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        }),
    ),
  );
});

async function fakeRegistry(
  answer: (path: string) => { status: number; body: string },
): Promise<string> {
  const server = createServer((request, response) => {
    const { status, body } = answer(request.url ?? '/');
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

describe('asking npm for the latest release', () => {
  it('reads the version of the latest tag of the tabline package', async () => {
    const asked: string[] = [];
    const registry = await fakeRegistry((path) => {
      asked.push(path);
      return { status: 200, body: JSON.stringify({ name: 'tabline', version: '0.3.1' }) };
    });
    expect(await npmLatestRelease({ TABLINE_NPM_REGISTRY: `${registry}/` })()).toEqual({
      version: '0.3.1',
      notes: { added: [], fixed: [] },
    });
    expect(asked).toEqual(['/@tabline-dev/tabline/latest']);
  });

  it('reads what the latest release added and fixed from its manifest', async () => {
    const registry = await fakeRegistry(() => ({
      status: 200,
      body: JSON.stringify({
        name: 'tabline',
        version: '0.3.1',
        releaseNotes: { added: ['Step search'], fixed: ['Lost drafts'] },
      }),
    }));
    expect(await npmLatestRelease({ TABLINE_NPM_REGISTRY: registry })()).toEqual({
      version: '0.3.1',
      notes: { added: ['Step search'], fixed: ['Lost drafts'] },
    });
  });

  it('answers nothing while the package is not published', async () => {
    const registry = await fakeRegistry(() => ({ status: 404, body: '"Not Found"' }));
    expect(await npmLatestRelease({ TABLINE_NPM_REGISTRY: registry })()).toBeNull();
  });

  it('answers nothing when the registry is out of reach', async () => {
    expect(await npmLatestRelease({ TABLINE_NPM_REGISTRY: 'http://127.0.0.1:9' })()).toBeNull();
  });
});

const noNotes = { added: [], fixed: [] };
const installedNotes = { added: ['Photos as session icons'], fixed: [] };
const publishedNotes = { added: ['Step search'], fixed: ['Lost drafts'] };

function published(version: string) {
  return Promise.resolve({ version, notes: publishedNotes });
}

describe('watching for a newer release', () => {
  it('offers tabline update with the notes of a newer release once it is out', async () => {
    const watch = startReleaseWatch({
      current: '0.1.0',
      currentNotes: installedNotes,
      latestRelease: () => published('0.2.0'),
      checkMs: 60_000,
    });
    await watch.check();
    expect(watch.view()).toEqual({
      current: '0.1.0',
      currentNotes: installedNotes,
      available: '0.2.0',
      availableNotes: publishedNotes,
      updateCommand: 'tabline update',
    });
    watch.stop();
  });

  it('offers nothing while the installed release is the latest', async () => {
    const watch = startReleaseWatch({
      current: '0.2.0',
      currentNotes: noNotes,
      latestRelease: () => published('0.2.0'),
      checkMs: 60_000,
    });
    await watch.check();
    expect(watch.view()).toEqual({
      current: '0.2.0',
      currentNotes: noNotes,
      available: null,
      availableNotes: null,
      updateCommand: null,
    });
    watch.stop();
  });

  it('keeps the last known release when a later check cannot reach npm', async () => {
    const answers = [{ version: '0.2.0', notes: publishedNotes }, null];
    const watch = startReleaseWatch({
      current: '0.1.0',
      currentNotes: noNotes,
      latestRelease: () => Promise.resolve(answers.shift() ?? null),
      checkMs: 60_000,
    });
    await watch.check();
    await watch.check();
    expect(watch.view().available).toBe('0.2.0');
    watch.stop();
  });

  it('never asks npm for a source checkout', async () => {
    const watch = startReleaseWatch({
      current: '0.1.0',
      currentNotes: noNotes,
      latestRelease: null,
      checkMs: 60_000,
    });
    await watch.check();
    expect(watch.view()).toEqual({
      current: '0.1.0',
      currentNotes: noNotes,
      available: null,
      availableNotes: null,
      updateCommand: null,
    });
    watch.stop();
  });
});

describe('the release the board reports', () => {
  it('names the installed version and the newer release with the command that installs it', async () => {
    const board = await startTestServer({ latestRelease: () => published('99.0.0') });
    boards.push(board);
    await expect
      .poll(async () => (await board.api('GET', '/api/release')).body)
      .toMatchObject({
        available: '99.0.0',
        availableNotes: publishedNotes,
        updateCommand: 'tabline update',
      });
    const { body } = await board.api('GET', '/api/release');
    expect((body as { current: string }).current).toMatch(/^\d+\.\d+\.\d+/);
  });
});
