import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openCloudDatabase } from '../src/database.ts';
import { waitlistExportCommand } from '../src/operator-commands.ts';
import {
  waitlistConsentText,
  waitlistCsvOf,
  waitlistEntries,
  waitlistRequestsPerHour,
  waitlistRequestsPerWideBucketHour,
} from '../src/waitlist.ts';
import { call, minute, start, startTestCloud, type TestCloud } from './cloud-harness.ts';

const site = 'https://tabline.tech';
const consentAt = (at: number) => ({ consentedAt: at, consentText: waitlistConsentText });

function join(
  test: TestCloud,
  body: unknown,
  options: { realIp?: string } = {},
): ReturnType<typeof call> {
  return call(test, 'POST', '/v1/waitlist', { body, ...options });
}

async function rawPost(
  test: TestCloud,
  headers: Record<string, string>,
  body: string,
): Promise<Response> {
  return fetch(`${test.cloud.url}/v1/waitlist`, { method: 'POST', headers, body });
}

function entriesOf(test: TestCloud) {
  const db = openCloudDatabase(test.stateDir);
  try {
    return waitlistEntries(db);
  } finally {
    db.close();
  }
}

describe('joining the waitlist', () => {
  it('records the normalised email, the plan, the source and the time', async () => {
    const test = await startTestCloud();
    expect(
      await join(test, {
        email: '  Ann@Example.com ',
        plan: 'pro',
        source: 'board',
        consent: true,
      }),
    ).toEqual({ status: 200, body: { joined: true, email: 'ann@example.com', plan: 'pro' } });
    expect(entriesOf(test)).toEqual([
      {
        email: 'ann@example.com',
        plan: 'pro',
        source: 'board',
        createdAt: start.getTime(),
        ...consentAt(start.getTime()),
      },
    ]);
  });

  it('names the consent text by its address and the date it was published', () => {
    expect(waitlistConsentText).toBe('https://tabline.tech/consent 2026-12-16');
  });

  it('refuses a sign-up without explicit consent and records nothing', async () => {
    const test = await startTestCloud();
    const refusal = {
      status: 400,
      body: { error: 'Agree to the consent text to join the waitlist' },
    };
    expect(await join(test, { email: 'ann@example.com', plan: 'pro', source: 'site' })).toEqual(
      refusal,
    );
    for (const consent of [false, 'true', 'yes', 1, null]) {
      expect(
        await join(test, { email: 'ann@example.com', plan: 'pro', source: 'site', consent }),
      ).toEqual(refusal);
    }
    expect(entriesOf(test)).toEqual([]);
  });

  it('renews the consent of an address that signs up again and keeps its first sign-up', async () => {
    const test = await startTestCloud();
    await join(test, { email: 'ann@example.com', plan: 'pro', source: 'site', consent: true });
    const db = openCloudDatabase(test.stateDir);
    db.exec('UPDATE waitlist SET consented_at = NULL, consent_text = NULL');
    db.close();
    test.advance(5 * minute);
    await join(test, { email: 'ann@example.com', plan: 'pro', source: 'board', consent: true });
    expect(entriesOf(test)).toEqual([
      {
        email: 'ann@example.com',
        plan: 'pro',
        source: 'site',
        createdAt: start.getTime(),
        ...consentAt(start.getTime() + 5 * minute),
      },
    ]);
  });

  it('keeps one entry per email and plan however often the same address signs up', async () => {
    const test = await startTestCloud();
    await join(test, { email: 'ann@example.com', plan: 'pro', source: 'site', consent: true });
    test.advance(5 * minute);
    expect(
      await join(test, { email: 'ANN@example.com', plan: 'pro', source: 'board', consent: true }),
    ).toEqual({
      status: 200,
      body: { joined: true, email: 'ann@example.com', plan: 'pro' },
    });
    await join(test, { email: 'ann@example.com', plan: 'team', source: 'site', consent: true });
    expect(entriesOf(test)).toEqual([
      {
        email: 'ann@example.com',
        plan: 'pro',
        source: 'site',
        createdAt: start.getTime(),
        ...consentAt(start.getTime() + 5 * minute),
      },
      {
        email: 'ann@example.com',
        plan: 'team',
        source: 'site',
        createdAt: start.getTime() + 5 * minute,
        ...consentAt(start.getTime() + 5 * minute),
      },
    ]);
  });

  it('refuses something that is not an email address', async () => {
    const test = await startTestCloud();
    expect(
      await join(test, { email: 'not an address', plan: 'pro', source: 'site', consent: true }),
    ).toEqual({
      status: 400,
      body: { error: 'Enter a valid email address' },
    });
    expect(entriesOf(test)).toEqual([]);
  });

  it('refuses a plan other than pro or team and a source other than board or site', async () => {
    const test = await startTestCloud();
    expect(
      await join(test, { email: 'ann@example.com', plan: 'gold', source: 'site', consent: true }),
    ).toEqual({
      status: 400,
      body: { error: 'Choose the pro or the team plan' },
    });
    expect(await join(test, { email: 'ann@example.com', plan: 'pro', source: 'mail' })).toEqual({
      status: 400,
      body: { error: 'The source must be board or site' },
    });
    expect(entriesOf(test)).toEqual([]);
  });

  it('takes the example sign-up the published OpenAPI document gives agents', async () => {
    const document = JSON.parse(
      readFileSync(new URL('../../../site/.well-known/openapi.json', import.meta.url), 'utf8'),
    ) as {
      paths: Record<
        string,
        { post: { requestBody: { content: Record<string, { example: unknown }> } } }
      >;
    };
    const example =
      document.paths['/v1/waitlist']?.post.requestBody.content['application/json']?.example;
    const test = await startTestCloud();
    expect((await join(test, example)).status).toBe(200);
    expect(entriesOf(test)).toHaveLength(1);
  });

  it('sends no email', async () => {
    const test = await startTestCloud();
    await join(test, { email: 'ann@example.com', plan: 'pro', source: 'site', consent: true });
    expect(test.mailer.sent).toEqual([]);
  });
});

describe('the waitlist rate limit', () => {
  it('takes ten sign-ups an hour from one browser address and again an hour later', async () => {
    const test = await startTestCloud();
    expect(waitlistRequestsPerHour).toBe(10);
    for (let index = 0; index < waitlistRequestsPerHour; index += 1) {
      const answer = await join(
        test,
        { email: `user${String(index)}@example.com`, plan: 'pro', source: 'site', consent: true },
        { realIp: '203.0.113.7' },
      );
      expect(answer.status).toBe(200);
    }
    expect(
      await join(
        test,
        { email: 'late@example.com', plan: 'pro', source: 'site', consent: true },
        { realIp: '203.0.113.7' },
      ),
    ).toEqual({ status: 429, body: { error: 'Too many sign-ups from this network; try later' } });
    expect(
      (
        await join(
          test,
          { email: 'other@example.com', plan: 'pro', source: 'site', consent: true },
          { realIp: '203.0.113.8' },
        )
      ).status,
    ).toBe(200);
    test.advance(60 * minute);
    expect(
      (
        await join(
          test,
          { email: 'late@example.com', plan: 'pro', source: 'site', consent: true },
          { realIp: '203.0.113.7' },
        )
      ).status,
    ).toBe(200);
    expect(entriesOf(test).map((entry) => entry.email)).toContain('late@example.com');
  });

  it('takes a hundred sign-ups an hour from one IPv4 /24', async () => {
    const test = await startTestCloud();
    expect(waitlistRequestsPerWideBucketHour).toBe(100);
    for (let index = 0; index < waitlistRequestsPerWideBucketHour; index += 1) {
      const answer = await join(
        test,
        { email: `user${String(index)}@example.com`, plan: 'team', source: 'site', consent: true },
        { realIp: `198.51.100.${String(index % 50)}` },
      );
      expect(answer.status).toBe(200);
    }
    const refused = await join(
      test,
      { email: 'late@example.com', plan: 'team', source: 'site', consent: true },
      { realIp: '198.51.100.200' },
    );
    expect(refused.status).toBe(429);
  });

  it('counts every IPv6 address of one /64 network as one browser', async () => {
    const test = await startTestCloud();
    for (let index = 1; index <= waitlistRequestsPerHour; index += 1) {
      const answer = await join(
        test,
        { email: `user${String(index)}@example.com`, plan: 'pro', source: 'site', consent: true },
        { realIp: `2001:db8:1:1::${String(index)}` },
      );
      expect(answer.status).toBe(200);
    }
    const sameNetwork = await join(
      test,
      { email: 'late@example.com', plan: 'pro', source: 'site', consent: true },
      { realIp: '2001:db8:1:1:ffff::1' },
    );
    expect(sameNetwork.status).toBe(429);
    const nextNetwork = await join(
      test,
      { email: 'late@example.com', plan: 'pro', source: 'site', consent: true },
      { realIp: '2001:db8:1:2::1' },
    );
    expect(nextNetwork.status).toBe(200);
  });

  it('takes at most the cloud-wide number of new entries an hour and tells the owner once', async () => {
    const test = await startTestCloud({ newWaitlistEntriesPerHour: 3 });
    const fromNetwork = (index: number) => `2001:db8:${String(index)}::1`;
    for (let index = 1; index <= 3; index += 1) {
      const answer = await join(
        test,
        { email: `user${String(index)}@example.com`, plan: 'pro', source: 'site', consent: true },
        { realIp: fromNetwork(index) },
      );
      expect(answer.status).toBe(200);
    }
    for (const index of [4, 5]) {
      expect(
        await join(
          test,
          { email: `user${String(index)}@example.com`, plan: 'pro', source: 'site', consent: true },
          { realIp: fromNetwork(index) },
        ),
      ).toEqual({ status: 429, body: { error: 'Too many sign-ups right now; try later' } });
    }
    const repeated = await join(
      test,
      { email: 'user1@example.com', plan: 'pro', source: 'board', consent: true },
      { realIp: fromNetwork(6) },
    );
    expect(repeated.status).toBe(200);
    const owner = test.logged.filter((line) => line.includes('OWNER ACTION'));
    expect(owner).toEqual([
      'tracker-cloud: OWNER ACTION the cloud took 3 new waitlist entries in the last hour and stopped taking more; check for abuse',
    ]);
    expect(entriesOf(test)).toHaveLength(3);
    test.advance(60 * minute);
    const later = await join(
      test,
      { email: 'user4@example.com', plan: 'pro', source: 'site', consent: true },
      { realIp: fromNetwork(7) },
    );
    expect(later.status).toBe(200);
  });

  it('counts a repeated sign-up of the same address too', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < waitlistRequestsPerHour; index += 1) {
      await join(
        test,
        { email: 'ann@example.com', plan: 'pro', source: 'site', consent: true },
        { realIp: '203.0.113.9' },
      );
    }
    const refused = await join(
      test,
      { email: 'ann@example.com', plan: 'pro', source: 'site', consent: true },
      { realIp: '203.0.113.9' },
    );
    expect(refused.status).toBe(429);
  });
});

describe('the waitlist from the landing page', () => {
  it('answers a preflight from an allowed origin with the CORS headers', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const response = await fetch(`${test.cloud.url}/v1/waitlist`, {
      method: 'OPTIONS',
      headers: {
        origin: site,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(site);
    expect(response.headers.get('access-control-allow-methods')).toBe('POST');
    expect(response.headers.get('access-control-allow-headers')).toBe('content-type');
    expect(response.headers.get('vary')).toBe('Origin');
  });

  it('gives no CORS headers to a preflight from another origin', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const response = await fetch(`${test.cloud.url}/v1/waitlist`, {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('lets the allowed origin read the answer to its sign-up', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const response = await rawPost(
      test,
      { origin: site, 'content-type': 'application/json' },
      JSON.stringify({ email: 'ann@example.com', plan: 'team', source: 'site', consent: true }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(site);
    expect(await response.json()).toEqual({
      joined: true,
      email: 'ann@example.com',
      plan: 'team',
    });
  });

  it('refuses a sign-up sent from a page on another origin and records nothing', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const response = await rawPost(
      test,
      { origin: 'https://evil.example', 'content-type': 'application/json' },
      JSON.stringify({ email: 'ann@example.com', plan: 'pro', source: 'site', consent: true }),
    );
    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(entriesOf(test)).toEqual([]);
  });

  it('keeps the CORS headers on an answer that failed inside the cloud', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const db = openCloudDatabase(test.stateDir);
    db.exec('DROP TABLE waitlist');
    db.close();
    const response = await rawPost(
      test,
      { origin: site, 'content-type': 'application/json' },
      JSON.stringify({ email: 'ann@example.com', plan: 'pro', source: 'site', consent: true }),
    );
    expect(response.status).toBe(500);
    expect(response.headers.get('access-control-allow-origin')).toBe(site);
    expect(await response.json()).toEqual({ error: 'Something went wrong' });
  });

  it('allows https://tabline.tech when no origins are set', async () => {
    const test = await startTestCloud();
    const response = await rawPost(
      test,
      { origin: site, 'content-type': 'application/json' },
      JSON.stringify({ email: 'ann@example.com', plan: 'pro', source: 'site', consent: true }),
    );
    expect(response.headers.get('access-control-allow-origin')).toBe(site);
  });

  it('takes the plain form a browser without JavaScript sends and answers with a page', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const response = await rawPost(
      test,
      { origin: site, 'content-type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        email: 'Ann@Example.com',
        plan: 'pro',
        source: 'site',
        consent: 'yes',
      }).toString(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const page = await response.text();
    expect(page).toContain('You’re on the list');
    expect(page).toContain('ann@example.com');
    expect(page).toContain(`href="${site}/#pricing"`);
    expect(entriesOf(test)).toEqual([
      {
        email: 'ann@example.com',
        plan: 'pro',
        source: 'site',
        createdAt: start.getTime(),
        ...consentAt(start.getTime()),
      },
    ]);
  });

  it('answers a plain form without the ticked consent box with a page and records nothing', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    for (const consent of [null, 'on', 'true']) {
      const fields: Record<string, string> = {
        email: 'ann@example.com',
        plan: 'pro',
        source: 'site',
      };
      if (consent !== null) fields['consent'] = consent;
      const response = await rawPost(
        test,
        { origin: site, 'content-type': 'application/x-www-form-urlencoded' },
        new URLSearchParams(fields).toString(),
      );
      expect(response.status).toBe(400);
      expect(await response.text()).toContain('Agree to the consent text to join the waitlist');
    }
    expect(entriesOf(test)).toEqual([]);
  });

  it('answers a plain form with a bad address with a page that says what is wrong', async () => {
    const test = await startTestCloud({ siteOrigins: [site] });
    const response = await rawPost(
      test,
      { origin: site, 'content-type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({
        email: '<b>nope</b>',
        plan: 'pro',
        source: 'site',
        consent: 'yes',
      }).toString(),
    );
    expect(response.status).toBe(400);
    const page = await response.text();
    expect(page).toContain('Enter a valid email address');
    expect(page).not.toContain('<b>nope</b>');
  });
});

describe('exporting the waitlist', () => {
  it('shows an entry made before consent was recorded with no consent time or text', async () => {
    const test = await startTestCloud();
    const db = openCloudDatabase(test.stateDir);
    db.prepare(
      "INSERT INTO waitlist (email, plan, source, created_at) VALUES ('old@example.com', 'pro', 'site', ?)",
    ).run(start.getTime());
    db.close();
    expect(entriesOf(test)).toEqual([
      {
        email: 'old@example.com',
        plan: 'pro',
        source: 'site',
        createdAt: start.getTime(),
        consentedAt: null,
        consentText: null,
      },
    ]);
  });

  it('writes a CSV with a header and one line per entry, oldest first', () => {
    expect(
      waitlistCsvOf([
        {
          email: 'ann@example.com',
          plan: 'pro',
          source: 'site',
          createdAt: start.getTime(),
          ...consentAt(start.getTime() + minute),
        },
        {
          email: 'bob@example.com',
          plan: 'team',
          source: 'board',
          createdAt: start.getTime(),
          consentedAt: null,
          consentText: null,
        },
      ]),
    ).toBe(
      [
        'email,plan,source,created_at,consented_at,consent_text',
        'ann@example.com,pro,site,2027-01-10T12:00:00.000Z,2027-01-10T12:01:00.000Z,https://tabline.tech/consent 2026-12-16',
        'bob@example.com,team,board,2027-01-10T12:00:00.000Z,,',
        '',
      ].join('\n'),
    );
  });

  it('keeps a spreadsheet from reading an address as a formula', () => {
    const at = start.getTime();
    const lines = waitlistCsvOf(
      ['=cmd@example.com', '+sum@example.com', '-x@example.com', '@at@example.com'].map(
        (email) => ({
          email,
          plan: 'pro' as const,
          source: 'site' as const,
          createdAt: at,
          ...consentAt(at),
        }),
      ),
    )
      .split('\n')
      .slice(1, -1);
    expect(lines.map((line) => line.split(',')[0])).toEqual([
      "'=cmd@example.com",
      "'+sum@example.com",
      "'-x@example.com",
      "'@at@example.com",
    ]);
  });

  it('quotes a cell that holds a comma or a quote', () => {
    expect(
      waitlistCsvOf([
        {
          email: 'a,"b"@example.com',
          plan: 'pro',
          source: 'site',
          createdAt: start.getTime(),
          ...consentAt(start.getTime()),
        },
      ]).split('\n')[1],
    ).toBe(
      '"a,""b""@example.com",pro,site,2027-01-10T12:00:00.000Z,2027-01-10T12:00:00.000Z,https://tabline.tech/consent 2026-12-16',
    );
  });

  it('prints the list from the operator command', async () => {
    const test = await startTestCloud();
    await join(test, { email: 'ann@example.com', plan: 'pro', source: 'board', consent: true });
    await join(test, { email: 'bob@example.com', plan: 'team', source: 'site', consent: true });
    const script = fileURLToPath(new URL('../src/waitlist-cli.ts', import.meta.url));
    const all = spawnSync(process.execPath, [script], {
      env: { ...process.env, CLOUD_STATE_DIR: test.stateDir },
      encoding: 'utf8',
    });
    expect(all.status).toBe(0);
    const consented = '2027-01-10T12:00:00.000Z,https://tabline.tech/consent 2026-12-16';
    expect(all.stdout.split('\n')).toEqual([
      'email,plan,source,created_at,consented_at,consent_text',
      `ann@example.com,pro,board,2027-01-10T12:00:00.000Z,${consented}`,
      `bob@example.com,team,site,2027-01-10T12:00:00.000Z,${consented}`,
      '',
    ]);
    const team = spawnSync(process.execPath, [script, 'team'], {
      env: { ...process.env, CLOUD_STATE_DIR: test.stateDir },
      encoding: 'utf8',
    });
    expect(team.stdout.split('\n').slice(1, -1)).toEqual([
      `bob@example.com,team,site,2027-01-10T12:00:00.000Z,${consented}`,
    ]);
    expect(waitlistExportCommand).toBe(
      'runuser -u tracker-cloud -- /opt/tracker-cloud/node/bin/node /opt/tracker-cloud/app/src/waitlist-cli.ts',
    );
  });
});
