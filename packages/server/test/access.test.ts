import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startServer } from '../src/index.ts';
import { rawRequest, startTestServer, tempHome } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

function builtWebRoot(): string {
  const root = tempFolder('tabline-web-');
  writeFileSync(join(root, 'index.html'), '<html><head></head><body>board</body></html>');
  writeFileSync(join(root, 'app.js'), 'console.log(1)');
  return root;
}

describe('access to the API', () => {
  it('listens on the loopback address only', async () => {
    const { url } = await startTestServer();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('answers with the token', async () => {
    const { api } = await startTestServer();
    expect(await api('GET', '/api/projects')).toEqual({ status: 200, body: [] });
  });

  it('refuses a request without the token', async () => {
    const { url } = await startTestServer();
    const response = await fetch(`${url}/api/projects`);
    expect(response.status).toBe(401);
  });

  it('refuses a request with a wrong token', async () => {
    const { url, token } = await startTestServer();
    const response = await fetch(`${url}/api/projects`, {
      headers: { authorization: `Bearer ${token.replace(/.$/, 'x')}` },
    });
    expect(response.status).toBe(401);
  });

  it('refuses a request from another origin even with the token', async () => {
    const { url, token } = await startTestServer();
    const response = await fetch(`${url}/api/projects`, {
      headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
  });

  it('accepts its own origin and origins it was told to allow', async () => {
    const { url, token } = await startTestServer({ allowedOrigins: ['http://localhost:5173'] });
    for (const origin of [url, 'http://localhost:5173']) {
      const response = await fetch(`${url}/api/projects`, {
        headers: { authorization: `Bearer ${token}`, origin },
      });
      expect(response.status).toBe(200);
    }
  });

  it('refuses a request addressed to another host name', async () => {
    const { url, token } = await startTestServer();
    const response = await rawRequest(url, {
      path: '/api/projects',
      headers: { host: 'evil.example', authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(403);
  });

  it('refuses the token in the query string on the API', async () => {
    const { url, token } = await startTestServer();
    const response = await fetch(`${url}/api/projects?token=${token}`);
    expect(response.status).toBe(401);
  });

  it('refuses an empty token in the query or the header', async () => {
    const { url } = await startTestServer();
    expect((await fetch(`${url}/api/projects?token=`)).status).toBe(401);
    const empty = await fetch(`${url}/api/projects`, { headers: { authorization: 'Bearer ' } });
    expect(empty.status).toBe(401);
  });

  it('answers 404 with a JSON error for an unknown endpoint', async () => {
    const { api } = await startTestServer();
    expect(await api('GET', '/api/nothing')).toEqual({
      status: 404,
      body: { error: 'No such endpoint' },
    });
  });
});

describe('an API path without an endpoint', () => {
  it.each(['/api', '/api/', '/api/cards/', '/api/cards/9007199254740993'])(
    'answers a JSON 404 for %s',
    async (path) => {
      const { api } = await startTestServer();
      expect(await api('GET', path)).toEqual({ status: 404, body: { error: 'No such endpoint' } });
    },
  );

  it('refuses /api without the token instead of serving the board', async () => {
    const { url } = await startTestServer({ webRoot: builtWebRoot() });
    expect((await rawRequest(url, { path: '/api' })).status).toBe(401);
  });
});

describe('the token file', () => {
  it('is created readable by the owner only and kept across restarts', async () => {
    const home = tempHome();
    const first = await startServer({ home, port: 0, webRoot: null });
    await first.close();
    const second = await startServer({ home, port: 0, webRoot: null });
    await second.close();
    expect(second.token).toBe(first.token);
    expect(second.token).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(join(home, 'token')).mode & 0o777).toBe(0o600);
  });
});

describe('a token file that cannot be trusted', () => {
  function homeWithToken(content: string, mode: number): string {
    const home = tempHome();
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'token'), content, { mode });
    chmodSync(join(home, 'token'), mode);
    return home;
  }

  it('is replaced when it is empty, and an empty token is still refused', async () => {
    const home = homeWithToken('', 0o600);
    const { url, token } = await startTestServer({ home });
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(join(home, 'token'), 'utf8').trim()).toBe(token);
    expect(statSync(join(home, 'token')).mode & 0o777).toBe(0o600);
    expect((await fetch(`${url}/api/projects?token=`)).status).toBe(401);
    const empty = await fetch(`${url}/api/projects`, { headers: { authorization: 'Bearer ' } });
    expect(empty.status).toBe(401);
  });

  it('is replaced when it is truncated', async () => {
    const home = homeWithToken('abc123', 0o600);
    const { token } = await startTestServer({ home });
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps a valid token but tightens its mode to 0600', async () => {
    const existing = 'a'.repeat(64);
    const home = homeWithToken(existing, 0o644);
    const { token } = await startTestServer({ home });
    expect(token).toBe(existing);
    expect(statSync(join(home, 'token')).mode & 0o777).toBe(0o600);
  });
});

const securityHeaders = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' blob: data:; frame-src blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

describe('the board page', () => {
  it('serves the page without credentials and never writes the token into it', async () => {
    const { url, token } = await startTestServer({ webRoot: builtWebRoot() });
    for (const path of ['/', '/somewhere/else', '/index.html']) {
      const response = await rawRequest(url, { path });
      expect(response.status).toBe(200);
      expect(response.body).toContain('board');
      expect(response.body).not.toContain(token);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('treats a token in the query string as an ordinary page request', async () => {
    const { url, token } = await startTestServer({ webRoot: builtWebRoot() });
    const response = await rawRequest(url, { path: `/?token=${token}` });
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['location']).toBeUndefined();
    expect(response.body).not.toContain(token);
  });

  it('never repeats the token in any response', async () => {
    const { url, token } = await startTestServer({ webRoot: builtWebRoot() });
    const wrong = token.replace(/.$/, 'x');
    const responses = [
      await rawRequest(url, { path: `/?token=${token}` }),
      await rawRequest(url, { path: `/missing.js?token=${token}` }),
      await rawRequest(url, { path: `/.hidden?token=${token}` }),
      await rawRequest(url, { path: `/api/projects?token=${token}` }),
      await rawRequest(url, {
        path: '/api/projects',
        headers: { authorization: `Bearer ${wrong}` },
      }),
      await rawRequest(url, {
        path: '/api/nothing',
        headers: { authorization: `Bearer ${token}` },
      }),
      await rawRequest(url, { path: `/api/projects?token=${token}`, method: 'POST' }),
      await rawRequest(url, { path: `//?token=${token}` }),
      await rawRequest(url, { path: `/?token=${token}`, headers: { host: 'evil.example' } }),
      await rawRequest(url, {
        path: `/?token=${token}`,
        headers: { origin: 'https://evil.example' },
      }),
      await rawRequest(url, { path: `/app.js?token=${token}`, method: 'POST' }),
    ];
    const unbuilt = await startTestServer({ webRoot: null });
    responses.push(await rawRequest(unbuilt.url, { path: `/?token=${unbuilt.token}` }));
    for (const response of responses) {
      expect(JSON.stringify(response.headers)).not.toContain(token);
      expect(response.body).not.toContain(token);
      expect(response.body).not.toContain(unbuilt.token);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('refuses a cookie carrying the valid token on the API', async () => {
    const { url, token } = await startTestServer();
    const response = await rawRequest(url, {
      path: '/api/projects',
      headers: { cookie: `tracker_token=${token}` },
    });
    expect(response.status).toBe(401);
  });

  it('refuses the token in the query string on the API even with a cookie', async () => {
    const { url, token } = await startTestServer();
    const response = await rawRequest(url, {
      path: `/api/projects?token=${token}`,
      headers: { cookie: `tracker_token=${token}` },
    });
    expect(response.status).toBe(401);
  });

  it('serves built assets without credentials', async () => {
    const { url } = await startTestServer({ webRoot: builtWebRoot() });
    const response = await fetch(`${url}/app.js`);
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await response.text()).toBe('console.log(1)');
  });

  it('does not serve files outside the built board', async () => {
    const { url } = await startTestServer({ webRoot: builtWebRoot() });
    const response = await rawRequest(url, { path: '/..%2f..%2fetc%2fpasswd' });
    expect(response.status).toBe(404);
  });

  it('explains how to build the board when it is not built', async () => {
    const { url } = await startTestServer({ webRoot: null });
    const response = await fetch(url);
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('npm run build');
  });

  it('answers HEAD without a body and refuses other methods with 405', async () => {
    const { url } = await startTestServer({ webRoot: builtWebRoot() });
    const head = await rawRequest(url, { method: 'HEAD', path: '/app.js' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    const post = await fetch(`${url}/app.js`, { method: 'POST' });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });

  it('does not serve paths with a segment starting with a dot', async () => {
    const root = builtWebRoot();
    writeFileSync(join(root, '.secret'), 'hidden');
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, '.git', 'config'), 'hidden');
    const { url } = await startTestServer({ webRoot: root });
    expect((await rawRequest(url, { path: '/.secret' })).status).toBe(404);
    expect((await rawRequest(url, { path: '/.git/config' })).status).toBe(404);
  });
});

describe('headers on static responses', () => {
  it('are present on the page, assets, a hidden path and the not-built page', async () => {
    const { url } = await startTestServer({ webRoot: builtWebRoot() });
    const responses = [
      await rawRequest(url, { path: '/' }),
      await rawRequest(url, { path: '/app.js' }),
      await rawRequest(url, { path: '/missing/../.x' }),
    ];
    const unbuilt = await startTestServer({ webRoot: null });
    responses.push(await rawRequest(unbuilt.url, { path: '/' }));
    for (const response of responses) {
      for (const [name, value] of Object.entries(securityHeaders)) {
        expect(response.headers[name]).toBe(value);
      }
    }
  });
});

describe('a request aimed at the board from another site', () => {
  it('is refused by host name without leaking the token', async () => {
    const { url, token } = await startTestServer({ webRoot: builtWebRoot() });
    const response = await rawRequest(url, { path: '/', headers: { host: 'evil.example' } });
    expect(response.status).toBe(403);
    expect(response.body).not.toContain(token);
  });

  it('is refused by origin', async () => {
    const { url, token } = await startTestServer({ webRoot: builtWebRoot() });
    const response = await rawRequest(url, {
      path: '/',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
    expect(response.body).not.toContain(token);
  });

  it('is refused on the API by host name even with the token', async () => {
    const { url, token } = await startTestServer({ webRoot: builtWebRoot() });
    const response = await rawRequest(url, {
      path: '/api/projects',
      headers: { host: 'evil.example', authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(403);
  });
});

describe('a request the server cannot handle', () => {
  it('answers 400 to a malformed target and keeps serving', async () => {
    const { url, api } = await startTestServer();
    const response = await rawRequest(url, { path: '//' });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.body)).toEqual({ error: 'Bad request' });
    expect((await api('GET', '/api/projects')).status).toBe(200);
  });

  it.skipIf(process.getuid?.() === 0)(
    'answers 500 and logs when an asset cannot be read, then keeps serving',
    async () => {
      const root = builtWebRoot();
      writeFileSync(join(root, 'locked.js'), 'x');
      chmodSync(join(root, 'locked.js'), 0o000);
      const { url, home } = await startTestServer({ webRoot: root });
      const response = await rawRequest(url, { path: '/locked.js' });
      expect(response.status).toBe(500);
      expect(JSON.parse(response.body)).toEqual({ error: 'Internal error' });
      expect(readFileSync(join(home, 'errors.log'), 'utf8')).toContain('EACCES');
      expect((await rawRequest(url, { path: '/app.js' })).status).toBe(200);
    },
  );
});

describe('starting on a port that is taken', () => {
  it('fails with the listen error and leaves nothing behind', async () => {
    const blocker = createServer();
    const port = await new Promise<number>((resolve) => {
      blocker.listen(0, '127.0.0.1', () => {
        resolve((blocker.address() as AddressInfo).port);
      });
    });
    const home = tempHome();
    await expect(startServer({ home, port, webRoot: null })).rejects.toMatchObject({
      code: 'EADDRINUSE',
    });
    blocker.close();
    const server = await startServer({ home, port: 0, webRoot: null });
    expect((await fetch(`${server.url}/api/projects`)).status).toBe(401);
    await server.close();
  });
});
