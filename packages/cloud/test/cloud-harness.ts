import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished } from 'vitest';
import { type CloudServerOptions, type RunningCloud, startCloud } from '../src/cloud.ts';
import type { Mailer, MailMessage } from '../src/mailer.ts';

export const minute = 60 * 1000;
export const day = 24 * 60 * minute;
export const start = new Date('2027-01-10T12:00:00.000Z');

export interface FakeMailer extends Mailer {
  readonly sent: MailMessage[];
  failing: boolean;
}

export function fakeMailer(): FakeMailer {
  const mailer: FakeMailer = {
    sent: [],
    failing: false,
    send: (message) => {
      if (mailer.failing) return Promise.reject(new Error('SMTP is down'));
      mailer.sent.push(message);
      return Promise.resolve();
    },
  };
  return mailer;
}

export interface TestCloud {
  readonly cloud: RunningCloud;
  readonly mailer: FakeMailer;
  readonly stateDir: string;
  readonly signingKey: KeyObject;
  readonly logged: string[];
  readonly advance: (milliseconds: number) => void;
  readonly now: () => Date;
}

export async function startTestCloud(
  overrides: Partial<CloudServerOptions> = {},
): Promise<TestCloud> {
  const stateDir = realpathSync(mkdtempSync(join(tmpdir(), 'trk-cloud-')));
  onTestFinished(() => {
    rmSync(stateDir, { recursive: true, force: true });
  });
  let time = start.getTime();
  const mailer = fakeMailer();
  const logged: string[] = [];
  const signingKey = generateKeyPairSync('ed25519').privateKey;
  const cloud = await startCloud({
    host: '127.0.0.1',
    port: 0,
    stateDir,
    trialDays: 14,
    signingKey,
    mailer,
    now: () => new Date(time),
    log: (line) => logged.push(line),
    publicUrl: 'https://cloud.example',
    plans: [
      { id: 'pro-1m', months: 1, price: '290.00' },
      { id: 'pro-3m', months: 3, price: '790.00' },
      { id: 'pro-12m', months: 12, price: '2900.00' },
    ],
    scheduleTicks: false,
    ...overrides,
  });
  onTestFinished(() => cloud.close());
  return {
    cloud,
    mailer,
    stateDir,
    signingKey,
    logged,
    advance: (milliseconds) => {
      time += milliseconds;
    },
    now: () => new Date(time),
  };
}

export interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

export async function call(
  test: TestCloud,
  method: string,
  path: string,
  options: { body?: unknown; token?: string; realIp?: string; raw?: string } = {},
): Promise<Answer> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token !== undefined) headers['authorization'] = `Bearer ${options.token}`;
  if (options.realIp !== undefined) headers['x-real-ip'] = options.realIp;
  const body =
    options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  const response = await fetch(`${test.cloud.url}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

export function requestCode(test: TestCloud, email: string, realIp?: string): Promise<Answer> {
  return call(test, 'POST', '/v1/sign-in', {
    body: { email },
    ...(realIp === undefined ? {} : { realIp }),
  });
}

export function lastCodeTo(test: TestCloud, email: string): string {
  const message = test.mailer.sent.filter((sent) => sent.to === email).at(-1);
  const code = /\b(\d{6})\b/.exec(message?.text ?? '')?.[1];
  if (code === undefined) throw new Error(`No code was sent to ${email}`);
  return code;
}

export function verify(
  test: TestCloud,
  email: string,
  code: string,
  deviceName = 'tracker board on laptop',
  realIp?: string,
) {
  return call(test, 'POST', '/v1/sign-in/verify', {
    body: { email, code, deviceName },
    ...(realIp === undefined ? {} : { realIp }),
  });
}

export async function signedIn(
  test: TestCloud,
  email = 'ann@example.com',
  deviceName = 'tracker board on laptop',
): Promise<string> {
  await requestCode(test, email);
  const { status, body } = await verify(test, email, lastCodeTo(test, email), deviceName);
  expect(status).toBe(200);
  if (typeof body['token'] !== 'string') throw new Error('No token in the answer');
  return body['token'];
}

export function wrongCodeFor(code: string): string {
  return code === '000000' ? '000001' : '000000';
}
