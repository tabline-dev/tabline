import { readFileSync } from 'node:fs';
import { isDomainName } from './server-fields.ts';

export const nodeVersion = 'v24.18.0';

export const deploySteps = [
  'Upload',
  'Node',
  'Relay',
  'Service',
  'Site',
  'Certificate',
  'Health',
] as const;

export const removeSteps = ['Service', 'Site', 'Files'] as const;

export const requiredPrograms = [
  'curl',
  'tar',
  'sha256sum',
  'openssl',
  'useradd',
  'systemctl',
  'nginx',
  'certbot',
  'flock',
] as const;

export const uploadCommand =
  'install -d -m 0700 /opt/tracker-relay/incoming && cat > /opt/tracker-relay/incoming/relay.tgz';

export const readSecretCommand = "sed -n 's/^RELAY_ENROLL_SECRET=//p' /etc/tracker-relay/env";

export const runRemoteScriptCommand = template('run-remote-script').trimEnd();

export interface InstallScriptOptions {
  readonly domain: string;
  readonly release: string;
  readonly announceSecret: boolean;
}

export function installScript(options: InstallScriptOptions): string {
  const domain = requireDomain(options.domain);
  if (!/^\d{14}-[0-9a-f]{12}$/.test(options.release)) {
    throw new Error(`${options.release} is not a release name`);
  }
  const http = withDomain('nginx-http.conf', domain);
  const site = [withDomain('nginx-common.conf', domain), http].join('\n');
  const fullSite = [site, withDomain('nginx-https.conf', domain)].join('\n');
  const header = [
    'set -Eeuo pipefail',
    `domain=${domain}`,
    `node_version=${nodeVersion}`,
    `release=${options.release}`,
    '',
  ].join('\n');
  return (
    header +
    fill(template('install.sh'), {
      __PROGRAMS__: requiredPrograms.join(' '),
      __UNIT__: template('tracker-relay.service').trimEnd(),
      __HTTP_SITE__: site.trimEnd(),
      __FULL_SITE__: fullSite.trimEnd(),
      __SECRET_NOTICE__: options.announceSecret ? secretNotice : '',
    })
  );
}

export function uninstallScript(options: { readonly purge: boolean }): string {
  return `set -Eeuo pipefail\npurge=${String(options.purge)}\n${template('uninstall.sh')}`;
}

export function checkScript(options: { readonly domain: string }): string {
  const domain = requireDomain(options.domain);
  return `set -uo pipefail\ndomain=${domain}\n${fill(template('check.sh'), {
    __PROGRAMS__: requiredPrograms.join(' '),
  })}`;
}

export function templateText(name: string): string {
  return template(name);
}

const secretNotice = [
  'if [ "$secret_is_new" = true ]; then',
  '  echo "Enrollment secret (shown once, also kept in /etc/tracker-relay/env): $secret"',
  'else',
  '  echo "The enrollment secret is unchanged; it is RELAY_ENROLL_SECRET in /etc/tracker-relay/env on the server."',
  'fi',
  'echo "Next, on your machine: tabline remote connect https://$domain"',
].join('\n');

export function requireDomain(domain: string): string {
  if (!isDomainName(domain)) throw new Error(`${domain} is not a domain name`);
  return domain;
}

export function template(name: string): string {
  return readFileSync(new URL(`./templates/${name}`, import.meta.url), 'utf8');
}

export function withDomain(name: string, domain: string): string {
  return template(name).replaceAll('__DOMAIN__', () => domain);
}

export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return Object.entries(values).reduce(
    (filled, [placeholder, value]) => filled.replaceAll(placeholder, () => value),
    text,
  );
}

export function releaseNameOf(tarballSha256: string, at: Date): string {
  const stamp = at.toISOString().replaceAll(/[-:T]/g, '').slice(0, 14);
  return `${stamp}-${tarballSha256.slice(0, 12)}`;
}
