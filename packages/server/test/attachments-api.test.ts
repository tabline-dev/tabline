import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join, relative } from 'node:path';
import {
  type Attachment,
  attachmentSizeLimit,
  type CardView,
  openDatabase,
  recordPendingAttachment,
} from '@tracker/core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { startTestServer, type TestServer, tempHome } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('rest of a png'),
]);

async function boardWithCard(server?: TestServer) {
  const board = server ?? (await startTestServer());
  const project = await board.api('POST', '/api/projects', { path: '/work/app' });
  const projectId = (project.body as { id: number }).id;
  const created = await board.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  return { board, cardId: (created.body as CardView).card.id };
}

function uploadPath(cardId: number, name: string, type = 'application/octet-stream'): string {
  const query = new URLSearchParams({ name, type });
  return `/api/cards/${String(cardId)}/attachments?${query.toString()}`;
}

async function upload(
  board: TestServer,
  cardId: number,
  name: string,
  data: Buffer,
  type = 'application/octet-stream',
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${board.url}${uploadPath(cardId, name, type)}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${board.token}`,
      'content-type': 'application/octet-stream',
    },
    body: data,
  });
  return { status: response.status, body: await response.json() };
}

async function uploaded(board: TestServer, cardId: number, name: string, data: Buffer) {
  const response = await upload(board, cardId, name, data);
  expect(response.status).toBe(201);
  return response.body as Attachment;
}

function cardFolder(board: TestServer, cardId: number): string {
  return join(board.home, 'attachments', String(cardId));
}

function streamWithoutLength(board: TestServer, path: string, totalBytes: number): Promise<number> {
  const target = new URL(board.url);
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(
      {
        host: target.hostname,
        port: target.port,
        method: 'POST',
        path,
        headers: {
          authorization: `Bearer ${board.token}`,
          'content-type': 'application/octet-stream',
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    outgoing.on('error', (error) => {
      reject(error);
    });
    const chunk = Buffer.alloc(1024 * 1024, 7);
    let sent = 0;
    const pump = () => {
      while (sent < totalBytes) {
        sent += chunk.length;
        if (!outgoing.write(chunk)) {
          outgoing.once('drain', pump);
          return;
        }
      }
      outgoing.end();
    };
    pump();
  });
}

async function served(board: TestServer, attachmentId: number) {
  const response = await fetch(`${board.url}/api/attachments/${String(attachmentId)}`, {
    headers: { authorization: `Bearer ${board.token}` },
  });
  return { response, data: Buffer.from(await response.arrayBuffer()) };
}

describe('uploading an attachment', () => {
  it('keeps the file private on disk and answers a pending record', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await upload(board, cardId, 'screen shot.png', png, 'image/png');
    expect(response).toMatchObject({
      status: 201,
      body: {
        cardId,
        noteId: null,
        planItemId: null,
        substepId: null,
        name: 'screen shot.png',
        mime: 'image/png',
        size: png.length,
        createdBy: 'user',
      },
    });
    const { path: storedPath, storedName } = response.body as Attachment;
    expect(storedName).toMatch(new RegExp(`^${String(cardId)}/[0-9a-f]{16}-screen_shot\\.png$`));
    expect(dirname(storedPath)).toBe(cardFolder(board, cardId));
    expect(storedPath).toMatch(/\/[0-9a-f]{16}-screen_shot\.png$/);
    expect(readFileSync(storedPath)).toEqual(png);
    expect(statSync(storedPath).mode & 0o777).toBe(0o600);
    expect(statSync(cardFolder(board, cardId)).mode & 0o777).toBe(0o700);
    expect(statSync(join(board.home, 'attachments')).mode & 0o777).toBe(0o700);
  });

  it('keeps a name that climbs out of the folder inside the card folder', async () => {
    const { board, cardId } = await boardWithCard();
    const attachment = await uploaded(board, cardId, '../../../etc/pass wd', png);
    expect(attachment.name).toBe('pass wd');
    expect(dirname(attachment.path)).toBe(cardFolder(board, cardId));
    expect(readdirSync(join(board.home, 'attachments'))).toEqual([String(cardId)]);
    const backslashed = await uploaded(board, cardId, '..\\..\\evil.png', png);
    expect(backslashed.name).toBe('evil.png');
    expect(dirname(backslashed.path)).toBe(cardFolder(board, cardId));
  });

  it('shortens a long stored name to 80 characters and keeps its extension', async () => {
    const { board, cardId } = await boardWithCard();
    const attachment = await uploaded(board, cardId, `${'ж'.repeat(120)}.tar.gz`, png);
    const storedName = attachment.path.split('/').at(-1) ?? '';
    const safeName = storedName.slice(17);
    expect(safeName).toHaveLength(80);
    expect(safeName).toMatch(/^_+\.gz$/);
  });

  it('records an unusable browser type as a plain byte stream', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await upload(board, cardId, 'notes.txt', Buffer.from('hi'), 'text/plain\n(x)');
    expect(response.body).toMatchObject({ mime: 'application/octet-stream' });
  });

  it('records a file whose bytes are not the image its type claims as a plain byte stream', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await upload(
      board,
      cardId,
      'fake.png',
      Buffer.from('<html></html>'),
      'image/png',
    );
    expect(response.body).toMatchObject({ mime: 'application/octet-stream' });
  });

  it('drops the direction overrides that would disguise a file name', async () => {
    const { board, cardId } = await boardWithCard();
    const attachment = await uploaded(board, cardId, 'photo\u202egnp.exe\u2066x\u2069\u200f', png);
    expect(attachment.name).toBe('photognp.exex');
  });

  it('takes a byte stream type written with parameters or in capitals', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await fetch(`${board.url}${uploadPath(cardId, 'a.bin')}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${board.token}`,
        'content-type': 'Application/Octet-Stream; charset=binary',
      },
      body: Buffer.from('bytes'),
    });
    expect(response.status).toBe(201);
  });

  it('refuses a body that is not sent as a byte stream', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await fetch(`${board.url}${uploadPath(cardId, 'page.html')}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${board.token}`, 'content-type': 'text/html' },
      body: '<html></html>',
    });
    expect(response.status).toBe(415);
    expect(existsSync(cardFolder(board, cardId))).toBe(false);
  });

  it('removes the partial file of an upload the browser abandons', async () => {
    const { board, cardId } = await boardWithCard();
    const target = new URL(board.url);
    const outgoing = httpRequest({
      host: target.hostname,
      port: target.port,
      method: 'POST',
      path: uploadPath(cardId, 'half.bin'),
      headers: {
        authorization: `Bearer ${board.token}`,
        'content-type': 'application/octet-stream',
        'content-length': String(4 * 1024 * 1024),
      },
    });
    outgoing.on('error', () => undefined);
    outgoing.write(Buffer.alloc(1024 * 1024, 1));
    await vi.waitFor(() => {
      expect(readdirSync(cardFolder(board, cardId))).toHaveLength(1);
    });
    outgoing.destroy();
    await vi.waitFor(() => {
      expect(readdirSync(cardFolder(board, cardId))).toEqual([]);
    });
    expect(board.seed.prepare('SELECT * FROM attachment').all()).toEqual([]);
  });

  it('stops an upload that grows past 25 MB and removes the partial file', async () => {
    const { board, cardId } = await boardWithCard();
    const status = await streamWithoutLength(
      board,
      uploadPath(cardId, 'huge.bin'),
      attachmentSizeLimit + 2 * 1024 * 1024,
    );
    expect(status).toBe(413);
    expect(readdirSync(cardFolder(board, cardId))).toEqual([]);
    expect(board.seed.prepare('SELECT * FROM attachment').all()).toEqual([]);
  });

  it('refuses a declared length over 25 MB before writing anything', async () => {
    const { board, cardId } = await boardWithCard();
    const target = new URL(board.url);
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = httpRequest(
        {
          host: target.hostname,
          port: target.port,
          method: 'POST',
          path: uploadPath(cardId, 'huge.bin'),
          headers: {
            authorization: `Bearer ${board.token}`,
            'content-type': 'application/octet-stream',
            'content-length': String(attachmentSizeLimit + 1),
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      );
      outgoing.on('error', reject);
      outgoing.write('x');
    });
    expect(status).toBe(413);
    expect(existsSync(cardFolder(board, cardId))).toBe(false);
  });

  it('refuses an upload to a card that does not exist', async () => {
    const board = await startTestServer();
    expect((await upload(board, 42, 'a.png', png)).status).toBe(404);
  });

  it('refuses an upload without the token', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await fetch(`${board.url}${uploadPath(cardId, 'a.png')}`, {
      method: 'POST',
      body: png,
    });
    expect(response.status).toBe(401);
    expect(existsSync(cardFolder(board, cardId))).toBe(false);
  });
});

describe('attaching uploads', () => {
  it('shows the uploads on the note written with them', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'log.txt', Buffer.from('trace'));
    const response = await board.api('POST', `/api/cards/${String(cardId)}/notes`, {
      body: 'See the log',
      attachmentIds: [file.id],
    });
    expect(response.status).toBe(201);
    expect((response.body as CardView).notes).toMatchObject([
      { body: 'See the log', attachments: [{ id: file.id, name: 'log.txt' }] },
    ]);
  });

  it('writes a note that is only a photo', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'photo.jpg', png);
    const response = await board.api('POST', `/api/cards/${String(cardId)}/notes`, {
      body: '  ',
      attachmentIds: [file.id],
    });
    expect((response.body as CardView).notes).toMatchObject([
      { body: '', attachments: [{ id: file.id }] },
    ]);
  });

  it('still refuses an empty note without files', async () => {
    const { board, cardId } = await boardWithCard();
    const response = await board.api('POST', `/api/cards/${String(cardId)}/notes`, { body: '' });
    expect(response.status).toBe(400);
  });

  it('adds a step with an upload and names a step without text after its files', async () => {
    const { board, cardId } = await boardWithCard();
    const mockup = await uploaded(board, cardId, 'mockup.png', png);
    const spec = await uploaded(board, cardId, 'spec.pdf', Buffer.from('%PDF'));
    const response = await board.api('POST', `/api/cards/${String(cardId)}/items`, {
      text: '',
      attachmentIds: [mockup.id, spec.id],
    });
    expect((response.body as CardView).items).toMatchObject([
      { text: 'mockup.png, spec.pdf', attachments: [{ id: mockup.id }, { id: spec.id }] },
    ]);
  });

  it('refuses an upload of another card and writes no note', async () => {
    const { board, cardId } = await boardWithCard();
    const other = await boardWithCard(board);
    const file = await uploaded(board, other.cardId, 'secret.png', png);
    const response = await board.api('POST', `/api/cards/${String(cardId)}/notes`, {
      body: 'Mine now',
      attachmentIds: [file.id],
    });
    expect(response.status).toBe(400);
    const view = await board.api('GET', `/api/cards/${String(cardId)}`);
    expect((view.body as CardView).notes).toEqual([]);
  });

  it('adds one step when the same step with a photo is sent twice under one request id', async () => {
    const { board, cardId } = await boardWithCard();
    const photo = await uploaded(board, cardId, 'photo.jpg', png);
    const step = { text: 'Charger photo', attachmentIds: [photo.id], requestId: 'r-7f3a' };
    const first = await board.api('POST', `/api/cards/${String(cardId)}/items`, step);
    const second = await board.api('POST', `/api/cards/${String(cardId)}/items`, step);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect((second.body as CardView).items).toMatchObject([
      { text: 'Charger photo', attachments: [{ id: photo.id }] },
    ]);
  });

  it('adds one step named after its photo when that step is sent twice under one request id', async () => {
    const { board, cardId } = await boardWithCard();
    const photo = await uploaded(board, cardId, 'photo.jpg', png);
    const step = { text: '', attachmentIds: [photo.id], requestId: 'r-photo-only' };
    await board.api('POST', `/api/cards/${String(cardId)}/items`, step);
    const second = await board.api('POST', `/api/cards/${String(cardId)}/items`, step);
    expect(second.status).toBe(201);
    expect((second.body as CardView).items).toMatchObject([
      { text: 'photo.jpg', attachments: [{ id: photo.id }] },
    ]);
  });

  it('writes one note when the same note with a file is sent twice under one request id', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'log.txt', Buffer.from('trace'));
    const note = { body: 'See the log', attachmentIds: [file.id], requestId: 'r-note' };
    await board.api('POST', `/api/cards/${String(cardId)}/notes`, note);
    const second = await board.api('POST', `/api/cards/${String(cardId)}/notes`, note);
    expect(second.status).toBe(201);
    expect((second.body as CardView).notes).toMatchObject([
      { body: 'See the log', attachments: [{ id: file.id }] },
    ]);
  });

  it('adds one step when a step without files is sent twice under one request id', async () => {
    const { board, cardId } = await boardWithCard();
    const step = { text: 'Ship it', requestId: 'r-plain' };
    await board.api('POST', `/api/cards/${String(cardId)}/items`, step);
    await board.api('POST', `/api/cards/${String(cardId)}/items`, step);
    const view = await board.api('GET', `/api/cards/${String(cardId)}`);
    expect((view.body as CardView).items.map((item) => item.text)).toEqual(['Ship it']);
  });

  it('says a file already attached to a step is attached when another request reuses it', async () => {
    const { board, cardId } = await boardWithCard();
    const photo = await uploaded(board, cardId, 'photo.jpg', png);
    await board.api('POST', `/api/cards/${String(cardId)}/items`, {
      text: 'First',
      attachmentIds: [photo.id],
      requestId: 'r-first',
    });
    const again = await board.api('POST', `/api/cards/${String(cardId)}/items`, {
      text: 'First',
      attachmentIds: [photo.id],
      requestId: 'r-second',
    });
    expect(again.status).toBe(400);
    expect(again.body).toMatchObject({
      error: `Attachment ${String(photo.id)} is already attached to another step or note`,
    });
  });

  it('refuses more than ten files on one step', async () => {
    const { board, cardId } = await boardWithCard();
    const ids: number[] = [];
    for (let index = 0; index < 11; index += 1) {
      ids.push((await uploaded(board, cardId, `${String(index)}.png`, png)).id);
    }
    const response = await board.api('POST', `/api/cards/${String(cardId)}/items`, {
      text: 'Too many',
      attachmentIds: ids,
    });
    expect(response.status).toBe(400);
  });
});

describe('serving an attachment', () => {
  it('shows an image inline by its bytes, with nosniff and a policy that runs no script', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'shot.bin', png);
    const { response, data } = await served(board, file.id);
    expect(response.status).toBe(200);
    expect(data).toEqual(png);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-disposition')).toMatch(/^inline; /);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    );
  });

  it.each([
    ['page.html', 'text/html', '<html><script>alert(1)</script></html>'],
    ['fake.png', 'image/png', '<html><script>alert(1)</script></html>'],
    [
      'drawing.svg',
      'image/svg+xml',
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    ],
  ])('serves %s recorded as %s only as a download', async (name, type, content) => {
    const { board, cardId } = await boardWithCard();
    const response = await upload(board, cardId, name, Buffer.from(content), type);
    const { response: answer, data } = await served(board, (response.body as Attachment).id);
    expect(answer.status).toBe(200);
    expect(data.toString()).toBe(content);
    expect(answer.headers.get('content-type')).toBe('application/octet-stream');
    expect(answer.headers.get('content-disposition')).toMatch(/^attachment; /);
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    expect(answer.headers.get('content-security-policy')).toBe(
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    );
  });

  it('names the download after the original file', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'отчёт "v2".pdf', Buffer.from('%PDF'));
    const { response } = await served(board, file.id);
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="_______v2_.pdf"; filename*=UTF-8''${encodeURIComponent('отчёт "v2".pdf')}`,
    );
  });

  it('asks the browser to check again every time and answers 304 while the file is the same', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'shot.png', png);
    const { response } = await served(board, file.id);
    const etag = response.headers.get('etag') ?? '';
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    const again = await fetch(`${board.url}/api/attachments/${String(file.id)}`, {
      headers: { authorization: `Bearer ${board.token}`, 'if-none-match': `"other", W/${etag}` },
    });
    expect(again.status).toBe(304);
    expect(again.headers.get('etag')).toBe(etag);
    expect(again.headers.get('cache-control')).toBe('private, no-cache');
    expect((await again.arrayBuffer()).byteLength).toBe(0);
  });

  it('gives a different file a different tag, so a cached copy is never shown for it', async () => {
    const { board, cardId } = await boardWithCard();
    const first = await uploaded(board, cardId, 'shot.png', png);
    const second = await uploaded(board, cardId, 'shot.png', Buffer.from('other bytes'));
    const firstTag = (await served(board, first.id)).response.headers.get('etag') ?? '';
    const answer = await fetch(`${board.url}/api/attachments/${String(second.id)}`, {
      headers: { authorization: `Bearer ${board.token}`, 'if-none-match': firstTag },
    });
    expect(answer.status).toBe(200);
    expect(answer.headers.get('etag')).not.toBe(firstTag);
    expect(Buffer.from(await answer.arrayBuffer()).toString()).toBe('other bytes');
  });

  it('refuses without the token and answers 404 for an unknown attachment', async () => {
    const { board, cardId } = await boardWithCard();
    const file = await uploaded(board, cardId, 'shot.png', png);
    expect((await fetch(`${board.url}/api/attachments/${String(file.id)}`)).status).toBe(401);
    expect((await served(board, file.id + 1)).response.status).toBe(404);
  });
});

describe('starting the board', () => {
  it('removes pending uploads older than a day with their files and keeps the rest', async () => {
    const home = tempHome();
    const first = await boardWithCard(await startTestServer({ home }));
    const stale = await uploaded(first.board, first.cardId, 'stale.png', png);
    const kept = await uploaded(first.board, first.cardId, 'kept.png', png);
    await first.board.api('POST', `/api/cards/${String(first.cardId)}/notes`, {
      body: 'Kept',
      attachmentIds: [kept.id],
    });
    const fresh = recordPendingAttachment(first.board.seed, {
      cardId: first.cardId,
      name: 'fresh.png',
      mime: 'image/png',
      size: 1,
      storedName: `${String(first.cardId)}/fresh.png`,
      createdBy: 'user',
    });
    first.board.seed
      .prepare(
        "UPDATE attachment SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days') WHERE id IN (?, ?)",
      )
      .run(stale.id, kept.id);
    await first.board.close();
    const second = await startTestServer({ home });
    const ids = second.seed
      .prepare('SELECT id FROM attachment ORDER BY id')
      .all()
      .map((row) => row['id']);
    expect(ids).toEqual([kept.id, fresh.id]);
    expect(existsSync(stale.path)).toBe(false);
    expect(existsSync(kept.path)).toBe(true);
  });

  it('leaves every upload of the running board alone when a second board fails on its port', async () => {
    const home = tempHome();
    const { board, cardId } = await boardWithCard(await startTestServer({ home }));
    const old = await uploaded(board, cardId, 'old.png', png);
    board.seed
      .prepare(
        "UPDATE attachment SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days') WHERE id = ?",
      )
      .run(old.id);
    const inFlight = join(cardFolder(board, cardId), '0123456789abcdef-in-flight.bin');
    writeFileSync(inFlight, 'half');
    await expect(
      startTestServer({ home, port: Number(new URL(board.url).port) }),
    ).rejects.toThrow();
    expect(existsSync(inFlight)).toBe(true);
    expect(existsSync(old.path)).toBe(true);
    expect((await served(board, old.id)).response.status).toBe(200);
  });

  it('keeps uploads beside the database the board reads them from when tracker.db is a link', async () => {
    const home = tempHome();
    const elsewhere = tempFolder('tabline-real-db-');
    openDatabase(join(elsewhere, 'tracker.db')).close();
    symlinkSync(join(elsewhere, 'tracker.db'), join(home, 'tracker.db'));
    const { board, cardId } = await boardWithCard(await startTestServer({ home }));
    const file = await uploaded(board, cardId, 'shot.png', png);
    expect(file.path.startsWith(join(elsewhere, 'attachments', String(cardId)))).toBe(true);
    expect(existsSync(file.path)).toBe(true);
    const answer = await served(board, file.id);
    expect(answer.response.status).toBe(200);
    expect(answer.data).toEqual(png);
  });

  it('removes files a crashed upload left without a record and keeps recorded ones', async () => {
    const home = tempHome();
    const first = await boardWithCard(await startTestServer({ home }));
    const kept = await uploaded(first.board, first.cardId, 'kept.png', png);
    const orphan = join(cardFolder(first.board, first.cardId), '0123456789abcdef-orphan.bin');
    writeFileSync(orphan, 'half');
    await first.board.close();
    await startTestServer({ home });
    expect(existsSync(orphan)).toBe(false);
    expect(existsSync(kept.path)).toBe(true);
  });

  it.each([
    ['a symlink to the home', (home: string) => symlinkTo(home)],
    ['a relative home', (home: string) => relative(process.cwd(), home)],
    ['a home written with a trailing slash', (home: string) => `${home}/`],
  ])('keeps and serves every attachment when the board restarts through %s', async (_, spell) => {
    const home = tempHome();
    const first = await boardWithCard(await startTestServer({ home }));
    const attached = await uploaded(first.board, first.cardId, 'kept.png', png);
    await first.board.api('POST', `/api/cards/${String(first.cardId)}/notes`, {
      body: 'Kept',
      attachmentIds: [attached.id],
    });
    const pending = await uploaded(first.board, first.cardId, 'pending.txt', Buffer.from('soon'));
    await first.board.close();
    const second = await startTestServer({ home: spell(home) });
    for (const [attachment, data] of [
      [attached, png],
      [pending, Buffer.from('soon')],
    ] as const) {
      expect(existsSync(attachment.path)).toBe(true);
      const answer = await served(second, attachment.id);
      expect(answer.response.status).toBe(200);
      expect(answer.data).toEqual(data);
    }
  });

  it('starts past a folder and an unreadable entry among the attachments and logs them', async () => {
    const home = tempHome();
    const first = await boardWithCard(await startTestServer({ home }));
    const kept = await uploaded(first.board, first.cardId, 'kept.png', png);
    await first.board.close();
    const folderInCard = join(home, 'attachments', String(first.cardId), 'nested');
    mkdirSync(join(folderInCard, 'deeper'), { recursive: true });
    const lockedCard = join(home, 'attachments', '99');
    mkdirSync(lockedCard);
    writeFileSync(join(lockedCard, 'orphan.bin'), 'x');
    chmodSync(lockedCard, 0o000);
    onTestFinished(() => {
      chmodSync(lockedCard, 0o700);
    });
    const second = await startTestServer({ home });
    expect(existsSync(join(folderInCard, 'deeper'))).toBe(true);
    expect((await served(second, kept.id)).response.status).toBe(200);
    expect(readFileSync(join(home, 'errors.log'), 'utf8')).toContain('EACCES');
  });
});

function symlinkTo(home: string): string {
  const link = join(tempFolder('tabline-home-link-'), 'home');
  symlinkSync(home, link);
  return link;
}
