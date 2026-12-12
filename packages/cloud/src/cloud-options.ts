import { createPrivateKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

export class CloudSettingInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export interface Plan {
  readonly id: string;
  readonly months: number;
  readonly price: string;
}

export type SmtpSecurity = 'implicit' | 'starttls' | 'none';

export interface SmtpSettings {
  readonly host: string;
  readonly port: number;
  readonly security: SmtpSecurity;
  readonly from: string;
  readonly user?: string;
  readonly password?: string;
}

export interface CloudOptions {
  readonly host: string;
  readonly port: number;
  readonly stateDir: string;
  readonly publicUrl: string;
  readonly signingKeyPath: string;
  readonly trialDays: number;
  readonly newAddressCodesPerHour: number;
  readonly newWaitlistEntriesPerHour: number;
  readonly plans: readonly Plan[];
  readonly smtp: SmtpSettings;
  readonly yookassa: YooKassaShop | null;
  readonly yookassaTest: boolean;
  readonly npdEnabled: boolean;
  readonly ownerEmail: string | null;
  readonly ownerName: string | null;
  readonly ownerInn: string | null;
  readonly pagesDir: string;
  readonly siteOrigins: readonly string[];
}

export interface YooKassaShop {
  readonly shopId: string;
  readonly secretKey: string;
}

export const defaultPlans: readonly Plan[] = [
  { id: 'pro-1m', months: 1, price: '290.00' },
  { id: 'pro-3m', months: 3, price: '790.00' },
  { id: 'pro-12m', months: 12, price: '2900.00' },
];

const implicitTlsPort = 465;
const longestTrialDays = 365;
const longestPlanMonths = 120;

export function cloudOptionsOf(env: NodeJS.ProcessEnv): CloudOptions {
  return {
    host: textOf(env, 'CLOUD_HOST') ?? '127.0.0.1',
    port: portOf(env, 'CLOUD_PORT', 4700),
    stateDir: textOf(env, 'CLOUD_STATE_DIR') ?? '/var/lib/tracker-cloud',
    publicUrl: publicUrlOf(requiredText(env, 'CLOUD_PUBLIC_URL')),
    signingKeyPath: requiredText(env, 'CLOUD_SIGNING_KEY'),
    trialDays: trialDaysOf(textOf(env, 'CLOUD_TRIAL_DAYS')),
    newAddressCodesPerHour: countOf(env, 'CLOUD_NEW_SIGNIN_EMAILS_PER_HOUR', 300, 100_000),
    newWaitlistEntriesPerHour: countOf(env, 'CLOUD_NEW_WAITLIST_ENTRIES_PER_HOUR', 200, 100_000),
    plans: plansOf(textOf(env, 'CLOUD_PLANS')),
    smtp: smtpOf(env),
    yookassa: yookassaShopOf(env),
    yookassaTest: switchOf(env, 'YOOKASSA_TEST'),
    npdEnabled: switchOf(env, 'NPD_ENABLED'),
    ownerEmail: ownerEmailOf(textOf(env, 'CLOUD_OWNER_EMAIL')),
    ownerName: ownerNameOf(textOf(env, 'CLOUD_OWNER_NAME')),
    ownerInn: ownerInnOf(textOf(env, 'CLOUD_OWNER_INN')),
    pagesDir: textOf(env, 'CLOUD_PAGES_DIR') ?? '/etc/tracker-cloud/pages',
    siteOrigins: siteOriginsOf(textOf(env, 'CLOUD_SITE_ORIGINS')),
  };
}

function yookassaShopOf(env: NodeJS.ProcessEnv): YooKassaShop | null {
  const shopId = textOf(env, 'YOOKASSA_SHOP_ID');
  const secretKey = textOf(env, 'YOOKASSA_SECRET_KEY');
  if (shopId === undefined && secretKey === undefined) return null;
  if (secretKey === undefined) {
    throw new CloudSettingInvalid('YOOKASSA_SECRET_KEY must be set when YOOKASSA_SHOP_ID is');
  }
  if (shopId === undefined) {
    throw new CloudSettingInvalid('YOOKASSA_SHOP_ID must be set when YOOKASSA_SECRET_KEY is');
  }
  return { shopId, secretKey };
}

function switchOf(env: NodeJS.ProcessEnv, name: string): boolean {
  const raw = textOf(env, name);
  if (raw === undefined || raw === 'false') return false;
  if (raw === 'true') return true;
  throw new CloudSettingInvalid(`${name} must be true or false, got ${raw}`);
}

export function readSigningKey(path: string): KeyObject {
  let key: KeyObject;
  try {
    key = createPrivateKey(readFileSync(path));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CloudSettingInvalid(`CLOUD_SIGNING_KEY ${path} could not be read: ${reason}`);
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new CloudSettingInvalid(`CLOUD_SIGNING_KEY ${path} must be an Ed25519 private key`);
  }
  return key;
}

const bareAddress = /^[^\s<>@"]+@[^\s<>@"]+\.[^\s<>@"]+$/;
const namedAddress = /^[^\r\n<>"]*<([^\s<>@"]+@[^\s<>@"]+\.[^\s<>@"]+)>$/;

function smtpOf(env: NodeJS.ProcessEnv): SmtpSettings {
  const port = portOf(env, 'SMTP_PORT', 587);
  const from = requiredText(env, 'SMTP_FROM');
  if (!bareAddress.test(from) && !namedAddress.test(from)) {
    throw new CloudSettingInvalid(
      `SMTP_FROM must be an address like noreply@example.com or Tabline <noreply@example.com>`,
    );
  }
  const user = textOf(env, 'SMTP_USER');
  const password = textOf(env, 'SMTP_PASSWORD');
  if (user !== undefined && password === undefined) {
    throw new CloudSettingInvalid('SMTP_PASSWORD must be set when SMTP_USER is');
  }
  if (password !== undefined && user === undefined) {
    throw new CloudSettingInvalid('SMTP_USER must be set when SMTP_PASSWORD is');
  }
  return {
    host: requiredText(env, 'SMTP_HOST'),
    port,
    security: port === implicitTlsPort ? 'implicit' : 'starttls',
    from,
    ...(user === undefined || password === undefined ? {} : { user, password }),
  };
}

function publicUrlOf(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CloudSettingInvalid(`CLOUD_PUBLIC_URL must be a URL like https://cloud.example`);
  }
  const isWeb = url.protocol === 'https:' || url.protocol === 'http:';
  if (!isWeb || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new CloudSettingInvalid(
      `CLOUD_PUBLIC_URL must be an http or https origin without a path, got ${raw}`,
    );
  }
  return url.origin;
}

export const defaultSiteOrigins: readonly string[] = ['https://tabline.tech'];

function siteOriginsOf(raw: string | undefined): readonly string[] {
  if (raw === undefined) return defaultSiteOrigins;
  if (raw === 'none') return [];
  return raw
    .split(/[\s,]+/)
    .filter((entry) => entry !== '')
    .map((entry) => {
      if (!isWebOrigin(entry)) {
        throw new CloudSettingInvalid(
          `CLOUD_SITE_ORIGINS must list origins like https://tabline.tech, or be none; got ${entry}`,
        );
      }
      return entry;
    });
}

function isWebOrigin(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === raw;
  } catch {
    return false;
  }
}

function trialDaysOf(raw: string | undefined): number {
  if (raw === undefined) return 14;
  const days = /^\d{1,3}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(days >= 0 && days <= longestTrialDays)) {
    throw new CloudSettingInvalid(`CLOUD_TRIAL_DAYS must be a number of days from 0 to 365`);
  }
  return days;
}

function plansOf(raw: string | undefined): readonly Plan[] {
  if (raw === undefined) return defaultPlans;
  const invalid = () =>
    new CloudSettingInvalid(
      'CLOUD_PLANS must be a JSON list like [{"id":"pro-1m","months":1,"price":"290.00"}] with distinct ids',
    );
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  if (!Array.isArray(parsed) || parsed.length === 0) throw invalid();
  const plans = parsed.map((entry: unknown) => {
    const plan = planOf(entry);
    if (plan === null) throw invalid();
    return plan;
  });
  if (new Set(plans.map((plan) => plan.id)).size !== plans.length) throw invalid();
  return plans;
}

function planOf(entry: unknown): Plan | null {
  if (typeof entry !== 'object' || entry === null) return null;
  if (!('id' in entry) || !('months' in entry) || !('price' in entry)) return null;
  const { id, months, price } = entry;
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return null;
  if (typeof months !== 'number' || !Number.isInteger(months)) return null;
  if (months < 1 || months > longestPlanMonths) return null;
  if (typeof price !== 'string' || !/^\d{1,7}\.\d{2}$/.test(price)) return null;
  return { id, months, price };
}

function textOf(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function requiredText(env: NodeJS.ProcessEnv, name: string): string {
  const value = textOf(env, name);
  if (value === undefined) throw new CloudSettingInvalid(`${name} must be set`);
  return value;
}

function portOf(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = textOf(env, name);
  if (raw === undefined) return fallback;
  if (!/^\d{1,5}$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535) {
    throw new CloudSettingInvalid(`${name} must be a port number, got ${raw}`);
  }
  return Number(raw);
}

function countOf(env: NodeJS.ProcessEnv, name: string, fallback: number, largest: number): number {
  const raw = textOf(env, name);
  if (raw === undefined) return fallback;
  const count = /^\d{1,9}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(count >= 1 && count <= largest)) {
    throw new CloudSettingInvalid(
      `${name} must be a whole number from 1 to ${String(largest)}, got ${raw}`,
    );
  }
  return count;
}

function ownerEmailOf(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  if (!bareAddress.test(raw)) {
    throw new CloudSettingInvalid(`CLOUD_OWNER_EMAIL must be one address like owner@example.com`);
  }
  return raw;
}

function ownerNameOf(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  if (raw.length > 200 || /\p{Cc}/u.test(raw)) {
    throw new CloudSettingInvalid('CLOUD_OWNER_NAME must be one line of up to 200 characters');
  }
  return raw;
}

function ownerInnOf(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  if (!/^(\d{10}|\d{12})$/.test(raw)) {
    throw new CloudSettingInvalid('CLOUD_OWNER_INN must be 10 or 12 digits');
  }
  return raw;
}
