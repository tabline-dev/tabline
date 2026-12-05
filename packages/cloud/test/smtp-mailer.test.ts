import { describe, expect, it, onTestFinished } from 'vitest';
import type { SmtpSettings } from '../src/cloud-options.ts';
import { signInCodeMessage } from '../src/mailer.ts';
import { createSmtpMailer, type SmtpMailerOptions } from '../src/smtp-mailer.ts';
import {
  type FakeSmtp,
  type FakeSmtpOptions,
  opensslIsInstalled,
  selfSignedCertificate,
  startFakeSmtp,
  type TestCertificate,
} from './fake-smtp.ts';

const withOpenssl = opensslIsInstalled();
let certificate: TestCertificate | undefined;

function testCertificate(): TestCertificate {
  certificate ??= selfSignedCertificate();
  return certificate;
}

async function fakeSmtp(options: FakeSmtpOptions = {}): Promise<FakeSmtp> {
  const smtp = await startFakeSmtp(options);
  onTestFinished(() => smtp.close());
  return smtp;
}

function settings(smtp: FakeSmtp, overrides: Partial<SmtpSettings> = {}): SmtpSettings {
  return {
    host: '127.0.0.1',
    port: smtp.port,
    security: 'none',
    from: 'Tracker <noreply@cloud.example>',
    ...overrides,
  };
}

function trusting(): SmtpMailerOptions {
  return { clientName: 'cloud.example', trustedCertificates: testCertificate().cert };
}

const message = signInCodeMessage('ann@example.com', '042917');

function bodyOf(data: string): { headers: string; text: string } {
  const split = data.indexOf('\r\n\r\n');
  const headers = data.slice(0, split);
  const text = Buffer.from(data.slice(split + 4).replace(/\r\n/g, ''), 'base64').toString('utf8');
  return { headers, text };
}

describe('the sign-in code email', () => {
  it('tells the code in Russian and how long it lasts', () => {
    expect(message.to).toBe('ann@example.com');
    expect(message.text).toBe('Код входа в Tracker: 042917. Он действует 10 минут.');
  });
});

describe('sending email over SMTP', () => {
  it('delivers a plain-text UTF-8 message to the recipient from the sender', async () => {
    const smtp = await fakeSmtp();
    await createSmtpMailer(settings(smtp), { clientName: 'cloud.example' }).send(message);
    expect(smtp.commands[0]).toBe('EHLO cloud.example');
    const [mail] = smtp.received;
    expect(mail?.mailFrom).toBe('MAIL FROM:<noreply@cloud.example>');
    expect(mail?.recipients).toEqual(['RCPT TO:<ann@example.com>']);
    const { headers, text } = bodyOf(mail?.data ?? '');
    expect(headers).toContain('From: Tracker <noreply@cloud.example>');
    expect(headers).toContain('To: ann@example.com');
    expect(headers).toContain(
      `Subject: =?UTF-8?B?${Buffer.from(message.subject).toString('base64')}?=`,
    );
    expect(headers).toContain('Content-Type: text/plain; charset=utf-8');
    expect(headers).toContain('Content-Transfer-Encoding: base64');
    expect(text).toBe(message.text);
    expect(smtp.commands.at(-1)).toBe('QUIT');
  });

  it('fails with the reply code alone when the server refuses the recipient', async () => {
    const smtp = await fakeSmtp({ refuseRecipient: true });
    const failure: unknown = await createSmtpMailer(settings(smtp))
      .send(message)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure instanceof Error ? failure.message : '').toBe(
      'The SMTP server answered 550 to RCPT',
    );
    expect(smtp.received).toEqual([]);
  });

  it('refuses a recipient that could inject headers or commands', async () => {
    const smtp = await fakeSmtp();
    const mailer = createSmtpMailer(settings(smtp));
    await expect(
      mailer.send({ ...message, to: 'ann@example.com\r\nRCPT TO:<eve@example.com>' }),
    ).rejects.toThrow(/recipient/);
    await expect(mailer.send({ ...message, to: 'a\u0000nn@example.com' })).rejects.toThrow(
      /recipient/,
    );
    expect(smtp.commands).toEqual([]);
  });

  it('gives up on a server that never answers', async () => {
    const smtp = await fakeSmtp({ silent: true });
    await expect(
      createSmtpMailer(settings(smtp), { timeoutMs: 200 }).send(message),
    ).rejects.toThrow(/timed out/);
  });

  it('refuses to go on without STARTTLS and never sends the credentials in the clear', async () => {
    const smtp = await fakeSmtp({ authMechanisms: ['PLAIN'] });
    const mailer = createSmtpMailer(
      settings(smtp, { security: 'starttls', user: 'mailer', password: 'secret' }),
    );
    await expect(mailer.send(message)).rejects.toThrow(/STARTTLS/);
    expect(smtp.credentials).toEqual([]);
    expect(smtp.commands.some((command) => command.startsWith('AUTH'))).toBe(false);
  });

  it.skipIf(!withOpenssl)(
    'switches to TLS with STARTTLS and signs in with AUTH PLAIN',
    async () => {
      const smtp = await fakeSmtp({ startTls: testCertificate(), authMechanisms: ['PLAIN'] });
      await createSmtpMailer(
        settings(smtp, { security: 'starttls', user: 'mailer', password: 'secret' }),
        trusting(),
      ).send(message);
      expect(smtp.credentials).toEqual(['\0mailer\0secret']);
      expect(smtp.received[0]?.overTls).toBe(true);
    },
  );

  it.skipIf(!withOpenssl)(
    'speaks TLS from the start on an implicit TLS port and signs in with AUTH LOGIN',
    async () => {
      const smtp = await fakeSmtp({ implicitTls: testCertificate(), authMechanisms: ['LOGIN'] });
      await createSmtpMailer(
        settings(smtp, { security: 'implicit', user: 'mailer', password: 'secret' }),
        trusting(),
      ).send(message);
      expect(smtp.credentials).toEqual(['mailer', 'secret']);
      expect(smtp.received[0]?.overTls).toBe(true);
    },
  );

  it.skipIf(!withOpenssl)('refuses a server whose certificate it does not trust', async () => {
    const smtp = await fakeSmtp({ startTls: testCertificate(), authMechanisms: ['PLAIN'] });
    const mailer = createSmtpMailer(
      settings(smtp, { security: 'starttls', user: 'mailer', password: 'secret' }),
    );
    await expect(mailer.send(message)).rejects.toThrow();
    expect(smtp.credentials).toEqual([]);
  });

  it('refuses to sign in when the server offers neither PLAIN nor LOGIN', async () => {
    const smtp = await fakeSmtp({ authMechanisms: ['CRAM-MD5'] });
    const mailer = createSmtpMailer(settings(smtp, { user: 'mailer', password: 'secret' }));
    await expect(mailer.send(message)).rejects.toThrow(/neither PLAIN nor LOGIN/);
    expect(smtp.credentials).toEqual([]);
  });
});
