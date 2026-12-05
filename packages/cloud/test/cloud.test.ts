import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { extendPro } from '../src/accounts.ts';
import { openCloudDatabase } from '../src/database.ts';
import { verifyEntitlement } from '../src/entitlement.ts';
import {
  call,
  day,
  lastCodeTo,
  minute,
  requestCode,
  signedIn,
  start,
  startTestCloud,
  type TestCloud,
  verify,
  wrongCodeFor,
} from './cloud-harness.ts';

describe('asking for a sign-in code', () => {
  it('emails a six-digit code and says it was sent', async () => {
    const test = await startTestCloud();
    expect(await requestCode(test, '  Ann@Example.com ')).toEqual({
      status: 200,
      body: { sent: true },
    });
    expect(test.mailer.sent).toHaveLength(1);
    expect(test.mailer.sent[0]?.to).toBe('ann@example.com');
    expect(test.mailer.sent[0]?.text).toMatch(
      /^Код входа в Tracker: \d{6}\. Он действует 10 минут\.$/,
    );
  });

  it('answers the same for an address with an account and one without', async () => {
    const test = await startTestCloud();
    await signedIn(test, 'ann@example.com');
    const known = await requestCode(test, 'ann@example.com');
    const unknown = await requestCode(test, 'bob@example.com');
    expect(known).toEqual(unknown);
  });

  it('refuses something that is not an email address', async () => {
    const test = await startTestCloud();
    expect(await requestCode(test, 'not an address')).toEqual({
      status: 400,
      body: { error: 'Enter a valid email address' },
    });
    expect(test.mailer.sent).toEqual([]);
  });

  it('sends at most five codes an hour to one address and still answers that it sent', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 6; index += 1) {
      expect(await requestCode(test, 'ann@example.com', `10.0.0.${String(index)}`)).toEqual({
        status: 200,
        body: { sent: true },
      });
    }
    expect(test.mailer.sent).toHaveLength(5);
    test.advance(60 * minute);
    await requestCode(test, 'ann@example.com', '10.0.1.1');
    expect(test.mailer.sent).toHaveLength(6);
  });

  it('sends at most five codes an hour for one address of the browser', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 6; index += 1) {
      await requestCode(test, `user${String(index)}@example.com`, '203.0.113.7');
    }
    expect(test.mailer.sent).toHaveLength(5);
    await requestCode(test, 'user9@example.com', '203.0.113.8');
    expect(test.mailer.sent).toHaveLength(6);
  });

  it('counts every IPv6 address of one /64 network as one browser', async () => {
    const test = await startTestCloud();
    for (let index = 1; index <= 7; index += 1) {
      await requestCode(test, `user${String(index)}@example.com`, `2001:db8::${String(index)}`);
    }
    expect(test.mailer.sent).toHaveLength(5);
    await requestCode(test, 'user9@example.com', '2001:db8:0:1::1');
    expect(test.mailer.sent).toHaveLength(6);
  });

  it('counts an IPv4-mapped IPv6 address as its IPv4 address', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 3; index += 1) {
      await requestCode(test, `user${String(index)}@example.com`, '203.0.113.7');
    }
    for (let index = 3; index < 6; index += 1) {
      await requestCode(test, `user${String(index)}@example.com`, '::ffff:203.0.113.7');
    }
    expect(test.mailer.sent).toHaveLength(5);
  });

  it('takes the browser address from the socket when there is no X-Real-IP', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 6; index += 1) {
      await requestCode(test, `user${String(index)}@example.com`);
    }
    expect(test.mailer.sent).toHaveLength(5);
  });

  it('answers that it sent even when the email could not go out, and logs no code', async () => {
    const test = await startTestCloud();
    test.mailer.failing = true;
    expect(await requestCode(test, 'ann@example.com')).toEqual({
      status: 200,
      body: { sent: true },
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(test.logged.join('\n')).toContain('SMTP is down');
    expect(test.logged.join('\n')).not.toMatch(/\d{6}|ann@example\.com/);
  });
});

describe('signing in with the code', () => {
  it('gives a device token for the right code', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const { status, body } = await verify(
      test,
      'ANN@example.com',
      lastCodeTo(test, 'ann@example.com'),
    );
    expect(status).toBe(200);
    expect(body['token']).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('accepts each code only once', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const code = lastCodeTo(test, 'ann@example.com');
    expect((await verify(test, 'ann@example.com', code)).status).toBe(200);
    expect(await verify(test, 'ann@example.com', code)).toEqual({
      status: 400,
      body: { error: 'The code is wrong or has expired' },
    });
  });

  it('refuses a code after ten minutes', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    test.advance(10 * minute);
    expect(
      (await verify(test, 'ann@example.com', lastCodeTo(test, 'ann@example.com'))).status,
    ).toBe(400);
  });

  it('accepts a code just before ten minutes pass', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    test.advance(10 * minute - 1);
    expect(
      (await verify(test, 'ann@example.com', lastCodeTo(test, 'ann@example.com'))).status,
    ).toBe(200);
  });

  it('kills a code after five wrong tries', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const code = lastCodeTo(test, 'ann@example.com');
    for (let index = 0; index < 5; index += 1) {
      expect((await verify(test, 'ann@example.com', wrongCodeFor(code))).status).toBe(400);
    }
    expect((await verify(test, 'ann@example.com', code)).status).toBe(400);
  });

  it('accepts the right code after fewer than five wrong tries', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const code = lastCodeTo(test, 'ann@example.com');
    for (let index = 0; index < 4; index += 1) {
      await verify(test, 'ann@example.com', wrongCodeFor(code));
    }
    expect((await verify(test, 'ann@example.com', code)).status).toBe(200);
  });

  it('accepts only the newest code sent to an address', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const older = lastCodeTo(test, 'ann@example.com');
    await requestCode(test, 'ann@example.com');
    const newer = lastCodeTo(test, 'ann@example.com');
    if (older !== newer) expect((await verify(test, 'ann@example.com', older)).status).toBe(400);
    expect((await verify(test, 'ann@example.com', newer)).status).toBe(200);
  });

  it('answers a code for an address that never asked like a wrong code', async () => {
    const test = await startTestCloud();
    expect(await verify(test, 'bob@example.com', '123456')).toEqual({
      status: 400,
      body: { error: 'The code is wrong or has expired' },
    });
  });

  it('needs a device name', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const code = lastCodeTo(test, 'ann@example.com');
    expect(await verify(test, 'ann@example.com', code, '  ')).toEqual({
      status: 400,
      body: { error: 'Give the device a name of up to 100 characters' },
    });
    expect((await verify(test, 'ann@example.com', code)).status).toBe(200);
  });
});

describe('guessing codes from one browser', () => {
  it('stops checking codes after twenty wrong ones an hour and answers the same', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 20; index += 1) {
      expect(
        (await verify(test, `user${String(index)}@example.com`, '123456', 'board', '2001:db8::1'))
          .status,
      ).toBe(400);
    }
    await requestCode(test, 'ann@example.com', '198.51.100.1');
    const code = lastCodeTo(test, 'ann@example.com');
    expect(await verify(test, 'ann@example.com', code, 'board', '2001:db8::99')).toEqual({
      status: 400,
      body: { error: 'The code is wrong or has expired' },
    });
    expect((await verify(test, 'ann@example.com', code, 'board', '198.51.100.2')).status).toBe(200);
  });

  it('checks codes from that browser again an hour later', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 20; index += 1) {
      await verify(test, `user${String(index)}@example.com`, '123456', 'board', '203.0.113.7');
    }
    test.advance(60 * minute);
    await requestCode(test, 'ann@example.com', '198.51.100.1');
    const code = lastCodeTo(test, 'ann@example.com');
    expect((await verify(test, 'ann@example.com', code, 'board', '203.0.113.7')).status).toBe(200);
  });

  it('does not count a right code as a wrong one', async () => {
    const test = await startTestCloud();
    for (let index = 0; index < 19; index += 1) {
      await verify(test, `user${String(index)}@example.com`, '123456', 'board', '203.0.113.7');
    }
    for (const email of ['ann@example.com', 'bob@example.com']) {
      await requestCode(test, email, '198.51.100.1');
      const code = lastCodeTo(test, email);
      expect((await verify(test, email, code, 'board', '203.0.113.7')).status).toBe(200);
    }
  });
});

describe('limits for whole networks and the whole cloud', () => {
  it('sends at most fifty codes an hour into one IPv6 /48, however many /64s ask', async () => {
    const test = await startTestCloud();
    for (let network = 1; network <= 7; network += 1) {
      await requestCode(
        test,
        `probe${String(network)}@example.com`,
        `2001:db8:5:${String(network)}::1`,
      );
    }
    expect(test.mailer.sent).toHaveLength(7);
    for (let network = 8; network <= 60; network += 1) {
      await requestCode(
        test,
        `user${String(network)}@example.com`,
        `2001:db8:5:${String(network)}::1`,
      );
    }
    expect(test.mailer.sent).toHaveLength(50);
    await requestCode(test, 'other@example.com', '2001:db8:6::1');
    expect(test.mailer.sent).toHaveLength(51);
  });

  it('sends at most fifty codes an hour into one IPv4 /24', async () => {
    const test = await startTestCloud();
    for (let host = 1; host <= 60; host += 1) {
      await requestCode(test, `user${String(host)}@example.com`, `203.0.113.${String(host)}`);
    }
    expect(test.mailer.sent).toHaveLength(50);
    await requestCode(test, 'other@example.com', '203.0.114.1');
    expect(test.mailer.sent).toHaveLength(51);
  });

  it('stops checking codes from one IPv6 /48 after two hundred wrong ones an hour', async () => {
    const test = await startTestCloud();
    for (let network = 1; network <= 10; network += 1) {
      for (let index = 0; index < 20; index += 1) {
        await verify(
          test,
          `user${String(index)}@example.com`,
          '123456',
          'board',
          `2001:db8:5:${String(network)}::1`,
        );
      }
    }
    await requestCode(test, 'ann@example.com', '198.51.100.1');
    const code = lastCodeTo(test, 'ann@example.com');
    expect(await verify(test, 'ann@example.com', code, 'board', '2001:db8:5:99::1')).toEqual({
      status: 400,
      body: { error: 'The code is wrong or has expired' },
    });
    expect((await verify(test, 'ann@example.com', code, 'board', '2001:db8:6::1')).status).toBe(
      200,
    );
  });

  it('sends at most three hundred sign-in emails an hour in all and tells the owner once', async () => {
    const test = await startTestCloud();
    const browserOf = (index: number) => `10.${String(index >> 4)}.${String(index & 15)}.1`;
    for (let index = 0; index < 300; index += 1) {
      await requestCode(test, `user${String(index)}@example.com`, browserOf(index));
    }
    expect(test.mailer.sent).toHaveLength(300);
    expect(await requestCode(test, 'late@example.com', '192.0.2.1')).toEqual({
      status: 200,
      body: { sent: true },
    });
    await requestCode(test, 'later@example.com', '192.0.2.2');
    expect(test.mailer.sent).toHaveLength(300);
    expect(test.logged.filter((line) => line.includes('OWNER ACTION'))).toHaveLength(1);
    test.advance(60 * minute);
    await requestCode(test, 'late@example.com', '192.0.2.1');
    expect(test.mailer.sent).toHaveLength(301);
  });
});

describe('the cap on sign-in emails to new addresses', () => {
  it('still sends codes to addresses that have an account', async () => {
    const test = await startTestCloud({ newAddressCodesPerHour: 3 });
    await signedIn(test, 'ann@example.com');
    const sentBefore = test.mailer.sent.length;
    for (let index = 0; index < 5; index += 1) {
      await requestCode(test, `new${String(index)}@example.com`, `10.0.${String(index)}.1`);
    }
    expect(test.mailer.sent.length - sentBefore).toBe(3);
    expect(test.logged.filter((line) => line.includes('OWNER ACTION'))).toHaveLength(1);
    await requestCode(test, 'ann@example.com', '10.1.0.1');
    expect(test.mailer.sent.at(-1)?.to).toBe('ann@example.com');
    expect(test.mailer.sent.length - sentBefore).toBe(4);
  });
});

describe('the legal pages', () => {
  it('serve the offer and the privacy policy from the pages folder with the owner filled in', async () => {
    const pagesDir = realpathSync(mkdtempSync(join(tmpdir(), 'trk-cloud-pages-')));
    onTestFinished(() => {
      rmSync(pagesDir, { recursive: true, force: true });
    });
    writeFileSync(
      join(pagesDir, 'offer.md'),
      '# Оферта\n\nИсполнитель {{OWNER_NAME}}, ИНН {{OWNER_INN}}.',
    );
    const test = await startTestCloud({
      pagesDir,
      ownerName: 'Иванов <Иван>',
      ownerInn: '771234567890',
      ownerEmail: 'owner@cloud.example',
    });
    const offer = await fetch(`${test.cloud.url}/offer`);
    expect(offer.status).toBe(200);
    expect(offer.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(offer.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await offer.text()).toContain(
      '<p>Исполнитель Иванов &lt;Иван&gt;, ИНН 771234567890.</p>',
    );
    writeFileSync(join(pagesDir, 'offer.md'), '# Оферта\n\nНовая редакция.');
    expect(await (await fetch(`${test.cloud.url}/offer`)).text()).toContain('Новая редакция.');
    const privacy = await fetch(`${test.cloud.url}/privacy`);
    expect(privacy.status).toBe(404);
    expect(await privacy.text()).toContain('Страница ещё не опубликована');
  });
});

describe('a used-up cap on new addresses', () => {
  async function accountFor(test: TestCloud, email: string, realIp: string): Promise<void> {
    await requestCode(test, email, realIp);
    expect((await verify(test, email, lastCodeTo(test, email), 'board', realIp)).status).toBe(200);
  }

  function limitStateOf(test: TestCloud, ip: string, wideIp: string, email: string) {
    const db = openCloudDatabase(test.stateDir);
    try {
      const since = test.now().getTime() - 60 * minute;
      const count = (column: string, value: string) =>
        db
          .prepare(`SELECT count(*) AS n FROM sign_in_code WHERE ${column} = ? AND created_at > ?`)
          .get(value, since);
      return {
        ip: count('ip', ip),
        wideIp: count('wide_ip', wideIp),
        email: count('email', email),
      };
    } finally {
      db.close();
    }
  }

  it('costs an address without an account the same limits as one with an account', async () => {
    const test = await startTestCloud({ newAddressCodesPerHour: 2 });
    await accountFor(test, 'known@example.com', '10.1.0.1');
    test.advance(60 * minute);
    await requestCode(test, 'junk1@example.com', '10.2.0.1');
    await requestCode(test, 'junk2@example.com', '10.3.0.1');
    const sent = test.mailer.sent.length;
    await requestCode(test, 'known@example.com', '203.0.113.1');
    await requestCode(test, 'nobody@example.com', '198.51.100.1');
    expect(test.mailer.sent.length - sent).toBe(1);
    expect(limitStateOf(test, '198.51.100.1', '198.51.100.0/24', 'nobody@example.com')).toEqual(
      limitStateOf(test, '203.0.113.1', '203.0.113.0/24', 'known@example.com'),
    );
    expect(await verify(test, 'nobody@example.com', '000000', 'board', '198.51.100.9')).toEqual({
      status: 400,
      body: { error: 'The code is wrong or has expired' },
    });
  });

  it('lets no client tell from its own limits whether an address has an account', async () => {
    const test = await startTestCloud({ newAddressCodesPerHour: 2 });
    const own = ['own1', 'own2', 'own3', 'own4', 'own5'].map((name) => `${name}@example.com`);
    await accountFor(test, 'victim@example.com', '10.1.0.1');
    for (const [index, email] of own.entries()) {
      await accountFor(test, email, `10.4.${String(index)}.1`);
    }
    test.advance(60 * minute);
    await requestCode(test, 'junk1@example.com', '10.2.0.1');
    await requestCode(test, 'junk2@example.com', '10.3.0.1');
    const probe = async (target: string, ip: string) => {
      const before = test.mailer.sent.length;
      await requestCode(test, target, ip);
      for (const email of own) await requestCode(test, email, ip);
      return test.mailer.sent.slice(before).filter((message) => own.includes(message.to)).length;
    };
    expect(await probe('victim@example.com', '203.0.113.1')).toBe(4);
    expect(await probe('nobody@example.com', '198.51.100.1')).toBe(4);
  });

  it('tells the owner in the daily email', async () => {
    const test = await startTestCloud({
      newAddressCodesPerHour: 1,
      ownerEmail: 'owner@cloud.example',
    });
    await requestCode(test, 'first@example.com', '10.2.0.1');
    await requestCode(test, 'second@example.com', '10.3.0.1');
    await test.cloud.alertOwner();
    const alert = test.mailer.sent.find((message) => message.to === 'owner@cloud.example');
    expect(alert?.subject).toBe('Tracker cloud needs you');
    expect(alert?.text).toContain('stopped sending sign-in emails to new addresses');
    expect(alert?.text).toContain('CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR');
    expect(alert?.text).not.toContain('second@example.com');
  });
});

describe('stored credentials', () => {
  it('keeps neither the sign-in code nor the device token in the clear', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    const code = lastCodeTo(test, 'ann@example.com');
    const { body } = await verify(test, 'ann@example.com', code);
    const token = String(body['token']);
    const db = openCloudDatabase(test.stateDir);
    const stored = JSON.stringify([
      db.prepare('SELECT * FROM sign_in_code').all(),
      db.prepare('SELECT * FROM device_session').all(),
    ]);
    db.close();
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(token);
  });
});

describe('the account', () => {
  it('shows the email, a fourteen-day trial, the signed-in boards and a signed entitlement', async () => {
    const test = await startTestCloud();
    const token = await signedIn(test);
    const { status, body } = await call(test, 'GET', '/v1/me', { token });
    expect(status).toBe(200);
    const trialEnd = new Date(start.getTime() + 14 * day).toISOString();
    expect(body).toMatchObject({
      email: 'ann@example.com',
      plan: 'trial',
      proUntil: trialEnd,
      payments: [],
      sessions: [
        {
          id: 1,
          name: 'tracker board on laptop',
          createdAt: start.toISOString(),
          lastSeenAt: start.toISOString(),
          current: true,
        },
      ],
    });
    const key = await call(test, 'GET', '/v1/public-key');
    const publicKey = key.body['publicKey'];
    if (typeof publicKey !== 'string') throw new Error('No public key');
    expect(verifyEntitlement(publicKey, body['entitlement'], start)).toEqual({
      accountId: 1,
      plan: 'trial',
      proUntil: trialEnd,
      issuedAt: start.toISOString(),
      expiresAt: new Date(start.getTime() + 7 * day).toISOString(),
    });
  });

  it('gives the trial only once', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(30 * day);
    const token = await signedIn(test);
    const { body } = await call(test, 'GET', '/v1/me', { token });
    expect(body).toMatchObject({ plan: 'free' });
  });

  it('shows Pro once a payment extended it', async () => {
    const test = await startTestCloud();
    const token = await signedIn(test);
    const db = openCloudDatabase(test.stateDir);
    extendPro(db, 1, 1, 'payment-1', test.now());
    db.close();
    const { body } = await call(test, 'GET', '/v1/me', { token });
    expect(body).toMatchObject({ plan: 'pro', proUntil: '2027-02-24T12:00:00.000Z' });
  });

  it('notes when a board was last seen at most once a minute', async () => {
    const test = await startTestCloud();
    const token = await signedIn(test);
    test.advance(30 * 1000);
    const soon = await call(test, 'GET', '/v1/me', { token });
    expect(soon.body['sessions']).toMatchObject([{ lastSeenAt: start.toISOString() }]);
    test.advance(31 * 1000);
    const seen = test.now().toISOString();
    const later = await call(test, 'GET', '/v1/me', { token });
    expect(later.body['sessions']).toMatchObject([{ lastSeenAt: seen }]);
    test.advance(1000);
    const again = await call(test, 'GET', '/v1/me', { token });
    expect(again.body['sessions']).toMatchObject([{ lastSeenAt: seen }]);
  });

  it('refuses a missing or unknown token', async () => {
    const test = await startTestCloud();
    const unauthorised = { status: 401, body: { error: 'Sign in again' } };
    expect(await call(test, 'GET', '/v1/me')).toEqual(unauthorised);
    expect(await call(test, 'GET', '/v1/me', { token: 'A'.repeat(43) })).toEqual(unauthorised);
    expect(await call(test, 'GET', '/v1/me', { token: 'short' })).toEqual(unauthorised);
  });
});

describe('signed-in boards', () => {
  it('signing out revokes only the calling board', async () => {
    const test = await startTestCloud();
    const laptop = await signedIn(test, 'ann@example.com', 'tracker board on laptop');
    const desktop = await signedIn(test, 'ann@example.com', 'tracker board on desktop');
    expect(await call(test, 'POST', '/v1/sign-out', { token: laptop })).toEqual({
      status: 200,
      body: { signedOut: true },
    });
    expect((await call(test, 'GET', '/v1/me', { token: laptop })).status).toBe(401);
    const { body } = await call(test, 'GET', '/v1/me', { token: desktop });
    expect(body['sessions']).toMatchObject([{ name: 'tracker board on desktop', current: true }]);
  });

  it('revokes another board of the same account', async () => {
    const test = await startTestCloud();
    const laptop = await signedIn(test, 'ann@example.com', 'tracker board on laptop');
    const desktop = await signedIn(test, 'ann@example.com', 'tracker board on desktop');
    const before = await call(test, 'GET', '/v1/me', { token: laptop });
    expect(before.body['sessions']).toMatchObject([
      { id: 1, current: true },
      { id: 2, current: false },
    ]);
    expect(await call(test, 'DELETE', '/v1/sessions/2', { token: laptop })).toEqual({
      status: 200,
      body: { revoked: true },
    });
    expect((await call(test, 'GET', '/v1/me', { token: desktop })).status).toBe(401);
    const after = await call(test, 'GET', '/v1/me', { token: laptop });
    expect(after.body['sessions']).toMatchObject([{ id: 1 }]);
  });

  it('cannot revoke a board of another account', async () => {
    const test = await startTestCloud();
    const ann = await signedIn(test, 'ann@example.com');
    const bob = await signedIn(test, 'bob@example.com');
    expect(await call(test, 'DELETE', '/v1/sessions/2', { token: ann })).toEqual({
      status: 404,
      body: { error: 'No such session' },
    });
    expect((await call(test, 'GET', '/v1/me', { token: bob })).status).toBe(200);
  });

  it('needs a token to revoke a board', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    expect((await call(test, 'DELETE', '/v1/sessions/1')).status).toBe(401);
  });
});

describe('requests the cloud refuses', () => {
  it('answers JSON for an unknown path or method', async () => {
    const test = await startTestCloud();
    expect(await call(test, 'GET', '/v1/nothing')).toEqual({
      status: 404,
      body: { error: 'Not found' },
    });
    expect(await call(test, 'GET', '/v1/sign-in')).toEqual({
      status: 405,
      body: { error: 'Method not allowed' },
    });
  });

  it('refuses a body that is not JSON', async () => {
    const test = await startTestCloud();
    expect(await call(test, 'POST', '/v1/sign-in', { raw: '{nope' })).toEqual({
      status: 400,
      body: { error: 'The body must be a JSON object' },
    });
  });

  it('refuses a body over 16 KB', async () => {
    const test = await startTestCloud();
    const raw = JSON.stringify({ email: 'ann@example.com', padding: 'x'.repeat(17 * 1024) });
    expect(await call(test, 'POST', '/v1/sign-in', { raw })).toEqual({
      status: 413,
      body: { error: 'The body is too large' },
    });
    expect(test.mailer.sent).toEqual([]);
  });
});
