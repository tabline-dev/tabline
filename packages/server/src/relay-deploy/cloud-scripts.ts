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
  'Sender address, like Tracker <noreply@example.com>',
  'YooKassa shop id (empty to leave payments off)',
  'YooKassa secret key (empty to leave payments off)',
  'Is this a YooKassa test shop? (y/n) [y]',
  'Issue receipts in Мой налог? (y/n) [n]',
  'Owner email for alerts and the legal pages',
  'Owner full name for the legal pages',
  'Owner INN for the legal pages',
] as const;

export const secretQuestions: ReadonlySet<number> = new Set([3, 6]);

function checkedValue(question: string, value: string): string {
  if (value.includes("'") || /\p{Cc}/u.test(value)) {
    throw new CloudAnswerInvalid(`${question}: quotes and control characters are not allowed`);
  }
  return value.trim();
}

function yesOrNo(question: string, raw: string, fallback: boolean): boolean {
  const answer = raw.trim().toLowerCase();
  if (answer === '') return fallback;
  if (answer === 'y' || answer === 'yes') return true;
  if (answer === 'n' || answer === 'no') return false;
  throw new CloudAnswerInvalid(`${question}: answer y or n`);
}

function bothOrNeither(first: string, second: string, names: string): void {
  if ((first === '') !== (second === '')) {
    throw new CloudAnswerInvalid(`${names}: give both or neither`);
  }
}

export function cloudSettingsFile(typedDomain: string, answers: readonly string[]): string {
  const domain = requireDomain(typedDomain.toLowerCase());
  if (answers.length < cloudQuestions.length) {
    throw new CloudAnswerInvalid('Some answers are missing');
  }
  const value = (index: number) => checkedValue(cloudQuestions[index] ?? '', answers[index] ?? '');
  const [smtpHost, rawPort, smtpUser, smtpPassword, smtpFrom, shopId, secretKey] = [
    0, 1, 2, 3, 4, 5, 6,
  ].map(value);
  const ownerEmail = value(9);
  const ownerName = value(10);
  const ownerInn = value(11);
  const required: [string | undefined, number][] = [
    [smtpHost, 0],
    [smtpFrom, 4],
    [ownerEmail, 9],
    [ownerName, 10],
  ];
  for (const [answer, index] of required) {
    if (answer === undefined || answer === '') {
      throw new CloudAnswerInvalid(`${cloudQuestions[index] ?? ''}: an answer is needed`);
    }
  }
  const smtpPort = rawPort === undefined || rawPort === '' ? '587' : rawPort;
  if (!/^\d{1,5}$/.test(smtpPort) || Number(smtpPort) > 65535) {
    throw new CloudAnswerInvalid(`${cloudQuestions[1]}: give a port number`);
  }
  if (!/^(\d{10}|\d{12})$/.test(ownerInn)) {
    throw new CloudAnswerInvalid(`${cloudQuestions[11]}: give 10 or 12 digits`);
  }
  bothOrNeither(smtpUser ?? '', smtpPassword ?? '', 'SMTP user and password');
  bothOrNeither(shopId ?? '', secretKey ?? '', 'YooKassa shop id and secret key');
  const yookassaTest = yesOrNo(cloudQuestions[7], answers[7] ?? '', true);
  const npdEnabled = yesOrNo(cloudQuestions[8], answers[8] ?? '', false);
  const quoted = (name: string, text: string | undefined) =>
    text === undefined || text === '' ? [] : [`${name}='${text}'`];
  return [
    'CLOUD_HOST=127.0.0.1',
    'CLOUD_PORT=4700',
    'CLOUD_STATE_DIR=/var/lib/tracker-cloud',
    `CLOUD_PUBLIC_URL=https://${domain}`,
    'CLOUD_SIGNING_KEY=/var/lib/tracker-cloud/signing-key.pem',
    'CLOUD_PAGES_DIR=/etc/tracker-cloud/pages',
    ...quoted('SMTP_HOST', smtpHost),
    `SMTP_PORT=${smtpPort}`,
    ...quoted('SMTP_USER', smtpUser),
    ...quoted('SMTP_PASSWORD', smtpPassword),
    ...quoted('SMTP_FROM', smtpFrom),
    ...quoted('YOOKASSA_SHOP_ID', shopId),
    ...quoted('YOOKASSA_SECRET_KEY', secretKey),
    `YOOKASSA_TEST=${String(yookassaTest)}`,
    `NPD_ENABLED=${String(npdEnabled)}`,
    ...quoted('CLOUD_OWNER_EMAIL', ownerEmail),
    ...quoted('CLOUD_OWNER_NAME', ownerName),
    `CLOUD_OWNER_INN=${ownerInn}`,
    '',
  ].join('\n');
}
