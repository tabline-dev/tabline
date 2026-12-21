import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';

export interface TestCertificate {
  readonly key: string;
  readonly cert: string;
}

export function opensslIsInstalled(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function selfSignedCertificate(): TestCertificate {
  const folder = mkdtempSync(join(tmpdir(), 'tabline-cloud-cert-'));
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        join(folder, 'key.pem'),
        '-out',
        join(folder, 'cert.pem'),
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-days',
        '1',
      ],
      { stdio: 'ignore' },
    );
    return {
      key: readFileSync(join(folder, 'key.pem'), 'utf8'),
      cert: readFileSync(join(folder, 'cert.pem'), 'utf8'),
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface FakeSmtpOptions {
  readonly implicitTls?: TestCertificate;
  readonly startTls?: TestCertificate;
  readonly authMechanisms?: readonly string[];
  readonly refuseRecipient?: boolean;
  readonly silent?: boolean;
}

export interface ReceivedMail {
  readonly mailFrom: string;
  readonly recipients: readonly string[];
  readonly data: string;
  readonly overTls: boolean;
}

export interface FakeSmtp {
  readonly port: number;
  readonly received: ReceivedMail[];
  readonly commands: string[];
  readonly credentials: string[];
  readonly close: () => Promise<void>;
}

export async function startFakeSmtp(options: FakeSmtpOptions = {}): Promise<FakeSmtp> {
  const received: ReceivedMail[] = [];
  const commands: string[] = [];
  const credentials: string[] = [];
  const sockets = new Set<Socket>();
  const server: Server = createServer((raw) => {
    sockets.add(raw);
    raw.on('close', () => sockets.delete(raw));
    raw.on('error', () => {
      raw.destroy();
    });
    if (options.silent === true) return;
    const socket =
      options.implicitTls === undefined
        ? raw
        : new TLSSocket(raw, { isServer: true, ...options.implicitTls });
    converse(socket, options.implicitTls !== undefined, true);
  });

  function converse(socket: Socket, overTls: boolean, greet: boolean): void {
    let buffered = '';
    let inData = false;
    let data = '';
    let mailFrom = '';
    let recipients: string[] = [];
    let loginStep: 'user' | 'password' | null = null;
    const reply = (line: string) => socket.write(`${line}\r\n`);
    const onData = (chunk: Buffer) => {
      buffered += chunk.toString('utf8');
      for (;;) {
        const end = buffered.indexOf('\r\n');
        if (end === -1) return;
        const line = buffered.slice(0, end);
        buffered = buffered.slice(end + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            received.push({ mailFrom, recipients, data, overTls });
            reply('250 queued');
          } else {
            data += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
          }
          continue;
        }
        if (loginStep !== null) {
          credentials.push(Buffer.from(line, 'base64').toString('utf8'));
          if (loginStep === 'user') {
            loginStep = 'password';
            reply('334 UGFzc3dvcmQ6');
          } else {
            loginStep = null;
            reply('235 accepted');
          }
          continue;
        }
        commands.push(line);
        const verb = line.split(' ')[0]?.toUpperCase() ?? '';
        if (verb === 'EHLO') {
          const extensions = [
            ...(options.startTls !== undefined && !overTls ? ['STARTTLS'] : []),
            ...(options.authMechanisms === undefined
              ? []
              : [`AUTH ${options.authMechanisms.join(' ')}`]),
          ];
          const lines = ['fake.smtp greets you', ...extensions];
          lines.forEach((text, index) => {
            reply(`250${index === lines.length - 1 ? ' ' : '-'}${text}`);
          });
        } else if (verb === 'STARTTLS' && options.startTls !== undefined) {
          reply('220 go ahead');
          socket.off('data', onData);
          const secure = new TLSSocket(socket, { isServer: true, ...options.startTls });
          converse(secure, true, false);
        } else if (verb === 'AUTH' && line.toUpperCase().startsWith('AUTH PLAIN ')) {
          credentials.push(Buffer.from(line.slice('AUTH PLAIN '.length), 'base64').toString());
          reply('235 accepted');
        } else if (verb === 'AUTH' && line.toUpperCase() === 'AUTH LOGIN') {
          loginStep = 'user';
          reply('334 VXNlcm5hbWU6');
        } else if (verb === 'MAIL') {
          mailFrom = line;
          recipients = [];
          reply('250 ok');
        } else if (verb === 'RCPT') {
          if (options.refuseRecipient === true) {
            reply(`550 5.1.1 ${line.slice('RCPT TO:'.length)}: Recipient address rejected`);
          } else {
            recipients.push(line);
            reply('250 ok');
          }
        } else if (verb === 'DATA') {
          inData = true;
          data = '';
          reply('354 go on');
        } else if (verb === 'QUIT') {
          reply('221 bye');
          socket.end();
        } else {
          reply('502 not implemented');
        }
      }
    };
    socket.on('data', onData);
    socket.on('error', () => {
      socket.destroy();
    });
    if (greet) reply('220 fake.smtp ready');
  }

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port for fake SMTP');
  return {
    port: address.port,
    received,
    commands,
    credentials,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => {
          resolve();
        });
      }),
  };
}
