import { randomBytes } from 'node:crypto';
import { connect as connectPlain, isIP, type Socket } from 'node:net';
import { type ConnectionOptions, connect as connectTls } from 'node:tls';
import type { SmtpSettings } from './cloud-options.ts';
import type { Mailer, MailMessage } from './mailer.ts';

export class SmtpFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export interface SmtpMailerOptions {
  readonly clientName?: string;
  readonly timeoutMs?: number;
  readonly trustedCertificates?: string;
}

interface Reply {
  readonly code: number;
  readonly lines: readonly string[];
}

interface ReplyReader {
  readonly next: () => Promise<Reply>;
  readonly detach: () => void;
}

const longestReplyBytes = 64 * 1024;
const safeAddress = /^[^<>"\\@]+@[^<>"\\@]+$/;
const printableAscii = /^[\x21-\x7e]+$/;

export function createSmtpMailer(settings: SmtpSettings, options: SmtpMailerOptions = {}): Mailer {
  return {
    send: (message) => deliver(settings, options, message),
  };
}

async function deliver(
  settings: SmtpSettings,
  options: SmtpMailerOptions,
  message: MailMessage,
): Promise<void> {
  if (!printableAscii.test(message.to) || !safeAddress.test(message.to)) {
    throw new SmtpFailed('The recipient is not a plain email address');
  }
  const sender = senderAddressOf(settings.from);
  const timeoutMs = options.timeoutMs ?? 30_000;
  let socket = await opened(settings, options, timeoutMs);
  let reader = replyReader(socket);
  const command: Command = async (line, expected, label = line.split(' ')[0] ?? line) => {
    socket.write(`${line}\r\n`);
    return expectReply(await reader.next(), expected, label);
  };
  try {
    expectReply(await reader.next(), [220], 'the greeting');
    const hello = `EHLO ${options.clientName ?? 'localhost'}`;
    let extensions = await command(hello, [250]);
    if (settings.security === 'starttls') {
      if (!offers(extensions, 'STARTTLS')) {
        throw new SmtpFailed('The SMTP server does not offer STARTTLS');
      }
      await command('STARTTLS', [220]);
      reader.detach();
      socket = await upgraded(socket, settings, options, timeoutMs);
      reader = replyReader(socket);
      extensions = await command(hello, [250]);
    }
    if (settings.user !== undefined && settings.password !== undefined) {
      await signIn(command, extensions, settings.user, settings.password);
    }
    await command(`MAIL FROM:<${sender}>`, [250]);
    await command(`RCPT TO:<${message.to}>`, [250, 251]);
    await command('DATA', [354]);
    await command(`${contentOf(settings.from, sender, message)}\r\n.`, [250], 'the message');
    await command('QUIT', [221]).catch(() => undefined);
  } finally {
    reader.detach();
    socket.end();
  }
}

type Command = (line: string, expected: readonly number[], label?: string) => Promise<Reply>;

async function signIn(
  command: Command,
  extensions: Reply,
  user: string,
  password: string,
): Promise<void> {
  const mechanisms = authMechanismsOf(extensions);
  if (mechanisms.includes('PLAIN')) {
    const token = Buffer.from(`\0${user}\0${password}`, 'utf8').toString('base64');
    await command(`AUTH PLAIN ${token}`, [235], 'AUTH PLAIN');
    return;
  }
  if (mechanisms.includes('LOGIN')) {
    await command('AUTH LOGIN', [334]);
    await command(Buffer.from(user, 'utf8').toString('base64'), [334], 'AUTH LOGIN');
    await command(Buffer.from(password, 'utf8').toString('base64'), [235], 'AUTH LOGIN');
    return;
  }
  throw new SmtpFailed('The SMTP server offers neither PLAIN nor LOGIN sign-in');
}

function offers(extensions: Reply, keyword: string): boolean {
  return extensions.lines.some((line) => line.toUpperCase().split(' ')[0] === keyword);
}

function authMechanismsOf(extensions: Reply): readonly string[] {
  const line = extensions.lines.find((entry) => /^AUTH[ =]/i.test(entry));
  return line === undefined ? [] : line.slice(5).toUpperCase().split(/\s+/);
}

function expectReply(reply: Reply, expected: readonly number[], label: string): Reply {
  if (!expected.includes(reply.code)) {
    throw new SmtpFailed(
      `The SMTP server answered ${String(reply.code)} ${reply.lines.join(' ')} to ${label}`,
    );
  }
  return reply;
}

function tlsOptionsOf(settings: SmtpSettings, options: SmtpMailerOptions): ConnectionOptions {
  return {
    host: settings.host,
    ...(isIP(settings.host) === 0 ? { servername: settings.host } : {}),
    ...(options.trustedCertificates === undefined ? {} : { ca: options.trustedCertificates }),
    minVersion: 'TLSv1.2',
  };
}

function opened(
  settings: SmtpSettings,
  options: SmtpMailerOptions,
  timeoutMs: number,
): Promise<Socket> {
  if (settings.security === 'implicit') {
    const socket = connectTls({ port: settings.port, ...tlsOptionsOf(settings, options) });
    return ready(socket, 'secureConnect', timeoutMs);
  }
  return ready(connectPlain({ host: settings.host, port: settings.port }), 'connect', timeoutMs);
}

function upgraded(
  plain: Socket,
  settings: SmtpSettings,
  options: SmtpMailerOptions,
  timeoutMs: number,
): Promise<Socket> {
  plain.setTimeout(0);
  const socket = connectTls({ socket: plain, ...tlsOptionsOf(settings, options) });
  return ready(socket, 'secureConnect', timeoutMs);
}

function ready(socket: Socket, event: string, timeoutMs: number): Promise<Socket> {
  socket.setTimeout(timeoutMs, () => {
    socket.destroy(new SmtpFailed('The SMTP server timed out'));
  });
  return new Promise((resolve, reject) => {
    const fail = (error: Error) => {
      reject(error);
    };
    socket.once('error', fail);
    socket.once(event, () => {
      socket.off('error', fail);
      resolve(socket);
    });
  });
}

function replyReader(socket: Socket): ReplyReader {
  let buffered = '';
  let lines: string[] = [];
  const replies: Reply[] = [];
  const waiting: { resolve: (reply: Reply) => void; reject: (error: Error) => void }[] = [];
  let failure: Error | null = null;

  const settle = () => {
    while (waiting.length > 0) {
      const reply = replies.shift();
      if (reply !== undefined) {
        waiting.shift()?.resolve(reply);
      } else if (failure !== null) {
        waiting.shift()?.reject(failure);
      } else {
        return;
      }
    }
  };
  const fail = (error: Error) => {
    failure ??= error;
    settle();
  };
  const onData = (chunk: Buffer) => {
    buffered += chunk.toString('utf8');
    if (buffered.length > longestReplyBytes) {
      socket.destroy(new SmtpFailed('The SMTP server sent an overlong reply'));
      return;
    }
    for (let end = buffered.indexOf('\r\n'); end !== -1; end = buffered.indexOf('\r\n')) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 2);
      const code = /^\d{3}/.test(line) ? Number(line.slice(0, 3)) : Number.NaN;
      if (Number.isNaN(code)) {
        fail(new SmtpFailed('The SMTP server sent a malformed reply'));
        return;
      }
      lines.push(line.slice(4));
      if (line[3] !== '-') {
        replies.push({ code, lines });
        lines = [];
      }
    }
    settle();
  };
  const onError = (error: Error) => {
    fail(error);
  };
  const onClose = () => {
    fail(new SmtpFailed('The SMTP server closed the connection'));
  };
  socket.on('data', onData);
  socket.on('error', onError);
  socket.on('close', onClose);
  return {
    next: () =>
      new Promise<Reply>((resolve, reject) => {
        waiting.push({ resolve, reject });
        settle();
      }),
    detach: () => {
      socket.off('data', onData);
      socket.off('close', onClose);
      socket.off('error', onError);
      socket.on('error', () => undefined);
    },
  };
}

function senderAddressOf(from: string): string {
  const named = /<([^<>]+)>$/.exec(from);
  return named?.[1] ?? from;
}

function contentOf(from: string, sender: string, message: MailMessage): string {
  const headers = [
    `From: ${fromHeaderOf(from, sender)}`,
    `To: ${message.to}`,
    `Subject: ${encodedWord(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${sender.split('@')[1] ?? 'localhost'}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  const body = Buffer.from(message.text, 'utf8').toString('base64');
  const bodyLines = body.match(/.{1,76}/g) ?? [];
  return [...headers, '', ...bodyLines].join('\r\n');
}

function fromHeaderOf(from: string, sender: string): string {
  if (from === sender) return sender;
  const name = from.slice(0, from.lastIndexOf('<')).trim();
  if (name === '') return `<${sender}>`;
  return /^[\x20-\x7e]*$/.test(name) ? `${name} <${sender}>` : `${encodedWord(name)} <${sender}>`;
}

function encodedWord(value: string): string {
  return /^[\x20-\x7e]*$/.test(value)
    ? value
    : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}
