import {
  fill,
  nodeVersion,
  requireDomain,
  requiredPrograms,
  template,
  withDomain,
} from './remote-scripts.ts';

export const cloudDeploySteps = [
  'Upload',
  'Node',
  'Cloud',
  'Service',
  'Site',
  'Certificate',
  'Health',
] as const;

export const cloudUploadCommand =
  'install -d -m 0700 /opt/tracker-cloud/incoming && cat > /opt/tracker-cloud/incoming/cloud.tgz';

export const cloudSettingsCheckCommand =
  'if [ -f /etc/tracker-cloud/env ]; then echo present; else echo absent; fi';

export const cloudSettingsUploadCommand =
  'install -d -m 0755 -o root -g root /etc/tracker-cloud && (umask 077 && cat > /etc/tracker-cloud/env.new)';

const cloudNode = '/opt/tracker-cloud/node/bin/node';

export const npdLoginCommand = `runuser -u tracker-cloud -- ${cloudNode} /opt/tracker-cloud/app/src/npd-login-cli.ts`;

export const receiptResolveCommand = `runuser -u tracker-cloud -- ${cloudNode} /opt/tracker-cloud/app/src/receipt-resolve-cli.ts`;

export const waitlistExportCommand = `runuser -u tracker-cloud -- ${cloudNode} /opt/tracker-cloud/app/src/waitlist-cli.ts`;

export function cloudInstallScript(options: {
  readonly domain: string;
  readonly release: string;
}): string {
  const domain = requireDomain(options.domain);
  if (!/^\d{14}-[0-9a-f]{12}$/.test(options.release)) {
    throw new Error(`${options.release} is not a release name`);
  }
  const http = withDomain('cloud-nginx-http.conf', domain);
  const site = [withDomain('cloud-nginx-common.conf', domain), http].join('\n');
  const fullSite = [site, withDomain('cloud-nginx-https.conf', domain)].join('\n');
  const header = [
    'set -Eeuo pipefail',
    `domain=${domain}`,
    `node_version=${nodeVersion}`,
    `release=${options.release}`,
    '',
  ].join('\n');
  return (
    header +
    fill(template('cloud-install.sh'), {
      __PROGRAMS__: requiredPrograms.join(' '),
      __UNIT__: template('tracker-cloud.service').trimEnd(),
      __HTTP_SITE__: site.trimEnd(),
      __FULL_SITE__: fullSite.trimEnd(),
    })
  );
}

export const cloudBackupPattern = /^\/root\/tracker-cloud-backup-\d{14}\.tar\.gz$/;

export const cloudDomainCommand =
  "sed -n 's|^CLOUD_PUBLIC_URL=https://||p' /etc/tracker-cloud/env 2>/dev/null || true";

export function cloudUninstallScript(options: {
  readonly purge: boolean;
  readonly backup?: string | null;
}): string {
  const backup = options.backup ?? null;
  if (backup !== null && !cloudBackupPattern.test(backup)) {
    throw new Error(`${backup} is not a cloud backup path`);
  }
  return `set -Eeuo pipefail\npurge=${String(options.purge)}\nbackup=${backup ?? 'none'}\n${template('cloud-uninstall.sh')}`;
}

export function cloudBackupScript(): string {
  return `set -Eeuo pipefail\n${template('cloud-backup.sh')}`;
}

export function cloudFetchBackupCommand(backup: string): string {
  if (!cloudBackupPattern.test(backup)) throw new Error(`${backup} is not a cloud backup path`);
  return `cat -- ${backup}`;
}

export class CloudAnswerInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export const cloudQuestions = [
  'SMTP host',
  'SMTP port [587]',
  'SMTP user (empty for none)',
  'SMTP password (empty for none)',
  'Sender address, like Tabline <noreply@example.com>',
  'YooKassa shop id (empty to leave payments off)',
  'YooKassa secret key (empty to leave payments off)',
  'Is this a YooKassa test shop? (y/n) [y]',
  'Issue receipts in Мой налог? (y/n) [n]',
  'Owner email for alerts and the legal pages',
  'Owner full name for the legal pages',
  'Owner INN for the legal pages',
] as const;

export const secretQuestions: ReadonlySet<number> = new Set([3, 6]);

const bareAddress = /^[^\s<>@"]+@[^\s<>@"]+\.[^\s<>@"]+$/;
const namedAddress = /^[^\r\n<>"]*<([^\s<>@"]+@[^\s<>@"]+\.[^\s<>@"]+)>$/;

export function answerOf(index: number, answers: readonly string[]): string {
  const raw = answers[index] ?? '';
  return secretQuestions.has(index) ? raw : raw.trim();
}

function yesOrNo(raw: string, fallback: boolean): boolean | null {
  const answer = raw.trim().toLowerCase();
  if (answer === '') return fallback;
  if (answer === 'y' || answer === 'yes') return true;
  if (answer === 'n' || answer === 'no') return false;
  return null;
}

function problemOf(index: number, answers: readonly string[]): string | null {
  const raw = answers[index] ?? '';
  if (raw.includes("'") || /\p{Cc}/u.test(raw))
    return 'quotes and control characters are not allowed';
  const value = answerOf(index, answers);
  const other = (at: number) => answerOf(at, answers);
  switch (index) {
    case 0:
      return /^[A-Za-z0-9.-]+$/.test(value) ? null : 'give a host name like smtp.example.com';
    case 1:
      return value === '' ||
        (/^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535)
        ? null
        : 'give a port number';
    case 3:
      return (other(2) === '') === (value === '')
        ? null
        : 'give both the SMTP user and password, or neither';
    case 4:
      return bareAddress.test(value) || namedAddress.test(value)
        ? null
        : 'give an address like noreply@example.com or Tabline <noreply@example.com>';
    case 5:
      return value === '' || /^\d{1,20}$/.test(value) ? null : 'give the digits of the shop id';
    case 6:
      return (other(5) === '') === (value === '')
        ? null
        : 'give both the shop id and the secret key, or neither';
    case 7:
    case 8:
      return yesOrNo(value, false) === null ? 'answer y or n' : null;
    case 9:
      return bareAddress.test(value) ? null : 'give one address like owner@example.com';
    case 10:
      return value !== '' && value.length <= 200
        ? null
        : 'give the full name, up to 200 characters';
    case 11:
      return /^(\d{10}|\d{12})$/.test(value) ? null : 'give 10 or 12 digits';
    default:
      return null;
  }
}

export function checkCloudAnswer(index: number, answers: readonly string[]): string | null {
  const problem = problemOf(index, answers);
  return problem === null ? null : `${cloudQuestions[index] ?? ''}: ${problem}`;
}

export function cloudSettingsFile(typedDomain: string, answers: readonly string[]): string {
  const domain = requireDomain(typedDomain.toLowerCase());
  if (answers.length < cloudQuestions.length) {
    throw new CloudAnswerInvalid('Some answers are missing');
  }
  for (const index of cloudQuestions.keys()) {
    const problem = checkCloudAnswer(index, answers);
    if (problem !== null) throw new CloudAnswerInvalid(problem);
  }
  const value = (index: number) => answerOf(index, answers);
  const smtpPort = value(1) === '' ? '587' : value(1);
  const quoted = (name: string, text: string) => (text === '' ? [] : [`${name}='${text}'`]);
  return [
    'CLOUD_HOST=127.0.0.1',
    'CLOUD_PORT=4700',
    'CLOUD_STATE_DIR=/var/lib/tracker-cloud',
    `CLOUD_PUBLIC_URL=https://${domain}`,
    'CLOUD_SIGNING_KEY=/var/lib/tracker-cloud/signing-key.pem',
    'CLOUD_PAGES_DIR=/etc/tracker-cloud/pages',
    ...quoted('SMTP_HOST', value(0)),
    `SMTP_PORT=${smtpPort}`,
    ...quoted('SMTP_USER', value(2)),
    ...quoted('SMTP_PASSWORD', value(3)),
    ...quoted('SMTP_FROM', value(4)),
    ...quoted('YOOKASSA_SHOP_ID', value(5)),
    ...quoted('YOOKASSA_SECRET_KEY', value(6)),
    `YOOKASSA_TEST=${String(yesOrNo(value(7), true))}`,
    `NPD_ENABLED=${String(yesOrNo(value(8), false))}`,
    ...quoted('CLOUD_OWNER_EMAIL', value(9)),
    ...quoted('CLOUD_OWNER_NAME', value(10)),
    `CLOUD_OWNER_INN=${value(11)}`,
    '',
  ].join('\n');
}
