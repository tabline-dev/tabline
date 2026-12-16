import { describe, expect, it } from 'vitest';
import { createSignInLinks } from '../src/sign-in-links.ts';
import { startTestServer } from './harness.ts';

async function issuedPath(server: Awaited<ReturnType<typeof startTestServer>>): Promise<string> {
  const { body, status } = await server.api('POST', '/api/sign-in-links');
  expect(status).toBe(201);
  return (body as { readonly path: string }).path;
}

describe('sign-in links', () => {
  it('signs a browser in once without the token in the link', async () => {
    const server = await startTestServer();
    const path = await issuedPath(server);
    expect(path).not.toContain(server.token);
    const first = await fetch(`${server.url}${path}`, { redirect: 'manual' });
    expect(first.status).toBe(302);
    expect(first.headers.get('location')).toBe(`/#token=${server.token}`);
    expect(first.headers.get('cache-control')).toBe('no-store');
    const second = await fetch(`${server.url}${path}`, { redirect: 'manual' });
    expect(second.headers.get('location')).toBe('/');
  });

  it('are issued only to a request that has the board token', async () => {
    const server = await startTestServer();
    const response = await fetch(`${server.url}/api/sign-in-links`, { method: 'POST' });
    expect(response.status).toBe(401);
  });

  it('stop working after their lifetime', () => {
    let now = 0;
    const links = createSignInLinks({ lifetimeMs: 60_000, now: () => now });
    const code = links.issue();
    now = 60_001;
    expect(links.redeem(code)).toBe(false);
  });
});
