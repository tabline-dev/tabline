import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { cloudOptionsOf, defaultPlans, readSigningKey } from '../src/cloud-options.ts';

const required = {
  CLOUD_PUBLIC_URL: 'https://cloud.example',
  CLOUD_SIGNING_KEY: '/etc/tracker-cloud/signing.pem',
  SMTP_HOST: 'smtp.example',
  SMTP_FROM: 'Tabline <noreply@cloud.example>',
};

function folder(): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-cloud-options-')));
  onTestFinished(() => {
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}

describe('cloud settings from the environment', () => {
  it('uses the defaults for port, address, state folder, trial, plans and SMTP port', () => {
    expect(cloudOptionsOf(required)).toEqual({
      host: '127.0.0.1',
      port: 4700,
      stateDir: '/var/lib/tracker-cloud',
      publicUrl: 'https://cloud.example',
      signingKeyPath: '/etc/tracker-cloud/signing.pem',
      trialDays: 14,
      newAddressCodesPerHour: 300,
      newWaitlistEntriesPerHour: 200,
      plans: defaultPlans,
      smtp: {
        host: 'smtp.example',
        port: 587,
        security: 'starttls',
        from: 'Tabline <noreply@cloud.example>',
      },
      yookassa: null,
      yookassaTest: false,
      npdEnabled: false,
      ownerEmail: null,
      ownerName: null,
      ownerInn: null,
      pagesDir: '/etc/tracker-cloud/pages',
      siteOrigins: ['https://tabline.tech'],
    });
  });

  it('offers one, three and twelve months for 290, 790 and 2900 by default', () => {
    expect(defaultPlans).toEqual([
      { id: 'pro-1m', months: 1, price: '290.00' },
      { id: 'pro-3m', months: 3, price: '790.00' },
      { id: 'pro-12m', months: 12, price: '2900.00' },
    ]);
  });

  it('takes every setting from the environment', () => {
    expect(
      cloudOptionsOf({
        ...required,
        CLOUD_PORT: '4800',
        CLOUD_HOST: '0.0.0.0',
        CLOUD_STATE_DIR: '/tmp/cloud',
        CLOUD_TRIAL_DAYS: '30',
        CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR: '50',
        CLOUD_NEW_WAITLIST_ENTRIES_PER_HOUR: '40',
        CLOUD_PLANS: '[{"id":"pro-6m","months":6,"price":"1500.00"}]',
        SMTP_PORT: '465',
        SMTP_USER: 'mailer',
        SMTP_PASSWORD: 'secret',
      }),
    ).toEqual({
      host: '0.0.0.0',
      port: 4800,
      stateDir: '/tmp/cloud',
      publicUrl: 'https://cloud.example',
      signingKeyPath: '/etc/tracker-cloud/signing.pem',
      trialDays: 30,
      newAddressCodesPerHour: 50,
      newWaitlistEntriesPerHour: 40,
      plans: [{ id: 'pro-6m', months: 6, price: '1500.00' }],
      smtp: {
        host: 'smtp.example',
        port: 465,
        security: 'implicit',
        from: 'Tabline <noreply@cloud.example>',
        user: 'mailer',
        password: 'secret',
      },
      yookassa: null,
      yookassaTest: false,
      npdEnabled: false,
      ownerEmail: null,
      ownerName: null,
      ownerInn: null,
      pagesDir: '/etc/tracker-cloud/pages',
      siteOrigins: ['https://tabline.tech'],
    });
  });

  it('takes the YooKassa shop, its test mode and receipts from the environment', () => {
    expect(
      cloudOptionsOf({
        ...required,
        YOOKASSA_SHOP_ID: '123456',
        YOOKASSA_SECRET_KEY: 'test_secret',
        YOOKASSA_TEST: 'true',
        NPD_ENABLED: 'true',
      }),
    ).toMatchObject({
      yookassa: { shopId: '123456', secretKey: 'test_secret' },
      yookassaTest: true,
      npdEnabled: true,
    });
    expect(
      cloudOptionsOf({ ...required, YOOKASSA_TEST: 'false', NPD_ENABLED: 'false' }),
    ).toMatchObject({ yookassaTest: false, npdEnabled: false });
  });

  it('refuses a YooKassa shop id without a secret key and a key without a shop id', () => {
    expect(() => cloudOptionsOf({ ...required, YOOKASSA_SHOP_ID: '123456' })).toThrow(
      /YOOKASSA_SECRET_KEY/,
    );
    expect(() => cloudOptionsOf({ ...required, YOOKASSA_SECRET_KEY: 'secret' })).toThrow(
      /YOOKASSA_SHOP_ID/,
    );
  });

  it('takes the owner email and refuses one that is not an address', () => {
    expect(
      cloudOptionsOf({ ...required, CLOUD_OWNER_EMAIL: 'owner@cloud.example' }).ownerEmail,
    ).toBe('owner@cloud.example');
    for (const value of [
      'owner',
      'Owner <owner@cloud.example>',
      'a@b.example\r\nBcc: x@y.example',
    ]) {
      expect(() => cloudOptionsOf({ ...required, CLOUD_OWNER_EMAIL: value })).toThrow(
        /CLOUD_OWNER_EMAIL/,
      );
    }
  });

  it('takes the owner name, INN and pages folder for the legal pages', () => {
    expect(
      cloudOptionsOf({
        ...required,
        CLOUD_OWNER_NAME: 'Иванов Иван Иванович',
        CLOUD_OWNER_INN: '771234567890',
        CLOUD_PAGES_DIR: '/srv/pages',
      }),
    ).toMatchObject({
      ownerName: 'Иванов Иван Иванович',
      ownerInn: '771234567890',
      pagesDir: '/srv/pages',
    });
    expect(() => cloudOptionsOf({ ...required, CLOUD_OWNER_INN: '12345' })).toThrow(
      /CLOUD_OWNER_INN/,
    );
    expect(() => cloudOptionsOf({ ...required, CLOUD_OWNER_NAME: 'a\u0007b' })).toThrow(
      /CLOUD_OWNER_NAME/,
    );
  });

  it('takes the landing origins allowed to join the waitlist as a list', () => {
    expect(
      cloudOptionsOf({
        ...required,
        CLOUD_SITE_ORIGINS: 'https://tabline.tech, https://liubimba.ru  http://localhost:8000',
      }).siteOrigins,
    ).toEqual(['https://tabline.tech', 'https://liubimba.ru', 'http://localhost:8000']);
  });

  it('allows no landing origin when the list is none', () => {
    expect(cloudOptionsOf({ ...required, CLOUD_SITE_ORIGINS: 'none' }).siteOrigins).toEqual([]);
  });

  it('refuses a landing origin with a path or another scheme', () => {
    for (const value of ['https://tabline.tech/', 'ftp://tabline.tech', 'tabline.tech']) {
      expect(() => cloudOptionsOf({ ...required, CLOUD_SITE_ORIGINS: value })).toThrow(
        /CLOUD_SITE_ORIGINS/,
      );
    }
  });

  it('refuses switches that are not true or false', () => {
    expect(() => cloudOptionsOf({ ...required, YOOKASSA_TEST: 'yes' })).toThrow(/YOOKASSA_TEST/);
    expect(() => cloudOptionsOf({ ...required, NPD_ENABLED: '1' })).toThrow(/NPD_ENABLED/);
  });

  it('refuses to start without a public URL, signing key, SMTP host or sender', () => {
    for (const name of Object.keys(required)) {
      const env = Object.fromEntries(Object.entries(required).filter(([key]) => key !== name));
      expect(() => cloudOptionsOf(env)).toThrow(new RegExp(name));
    }
  });

  it('refuses a cap on new waitlist entries that is not a whole number from 1', () => {
    for (const value of ['0', '-1', 'many', '100001']) {
      expect(() =>
        cloudOptionsOf({ ...required, CLOUD_NEW_WAITLIST_ENTRIES_PER_HOUR: value }),
      ).toThrow(/CLOUD_NEW_WAITLIST_ENTRIES_PER_HOUR/);
    }
  });

  it('refuses a public URL that is not http or https', () => {
    for (const value of ['cloud.example', 'ftp://cloud.example', 'https://cloud.example/path']) {
      expect(() => cloudOptionsOf({ ...required, CLOUD_PUBLIC_URL: value })).toThrow(
        /CLOUD_PUBLIC_URL/,
      );
    }
  });

  it('refuses ports that are not port numbers', () => {
    expect(() => cloudOptionsOf({ ...required, CLOUD_PORT: 'http' })).toThrow(/CLOUD_PORT/);
    expect(() => cloudOptionsOf({ ...required, SMTP_PORT: '70000' })).toThrow(/SMTP_PORT/);
  });

  it('refuses a trial that is not a whole number of days up to a year', () => {
    for (const value of ['-1', '1.5', 'two', '366']) {
      expect(() => cloudOptionsOf({ ...required, CLOUD_TRIAL_DAYS: value })).toThrow(
        /CLOUD_TRIAL_DAYS/,
      );
    }
  });

  it('refuses a cap on new sign-in emails that is not a whole number from 1', () => {
    for (const value of ['0', '-1', '2.5', 'many', '100001']) {
      expect(() =>
        cloudOptionsOf({ ...required, CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR: value }),
      ).toThrow(/CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR/);
    }
  });

  it('refuses an SMTP user without a password and a password without a user', () => {
    expect(() => cloudOptionsOf({ ...required, SMTP_USER: 'mailer' })).toThrow(/SMTP_PASSWORD/);
    expect(() => cloudOptionsOf({ ...required, SMTP_PASSWORD: 'secret' })).toThrow(/SMTP_USER/);
  });

  it('refuses a sender that is not an email address', () => {
    for (const value of ['nobody', 'Tabline <nobody>', 'a@b.example\r\nBcc: x@y.example']) {
      expect(() => cloudOptionsOf({ ...required, SMTP_FROM: value })).toThrow(/SMTP_FROM/);
    }
  });

  it('refuses plans that are not a list of distinct plans with months and a price', () => {
    for (const value of [
      'not json',
      '{}',
      '[]',
      '[{"id":"pro-1m","months":1}]',
      '[{"id":"pro-1m","months":0,"price":"290.00"}]',
      '[{"id":"pro-1m","months":1.5,"price":"290.00"}]',
      '[{"id":"pro-1m","months":1,"price":"290"}]',
      '[{"id":"Pro 1m","months":1,"price":"290.00"}]',
      '[{"id":"pro-1m","months":1,"price":"290.00"},{"id":"pro-1m","months":2,"price":"500.00"}]',
    ]) {
      expect(() => cloudOptionsOf({ ...required, CLOUD_PLANS: value })).toThrow(/CLOUD_PLANS/);
    }
  });
});

describe('the entitlement signing key', () => {
  it('reads an Ed25519 private key in PEM', () => {
    const path = join(folder(), 'signing.pem');
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    expect(readSigningKey(path).asymmetricKeyType).toBe('ed25519');
  });

  it('refuses to start when the key file is missing', () => {
    expect(() => readSigningKey(join(folder(), 'missing.pem'))).toThrow(/CLOUD_SIGNING_KEY/);
  });

  it('refuses a key that is not an Ed25519 private key', () => {
    const path = join(folder(), 'signing.pem');
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    expect(() => readSigningKey(path)).toThrow(/Ed25519/);
    writeFileSync(path, 'not a key');
    expect(() => readSigningKey(path)).toThrow(/CLOUD_SIGNING_KEY/);
  });
});
