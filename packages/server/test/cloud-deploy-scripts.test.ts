import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  npdLoginCommand as cloudNpdLoginCommand,
  receiptResolveCommand as cloudReceiptResolveCommand,
  waitlistExportCommand as cloudWaitlistExportCommand,
} from '../../cloud/src/operator-commands.ts';
import {
  CloudAnswerInvalid,
  checkCloudAnswer,
  cloudBackupScript,
  cloudDeploySteps,
  cloudDomainCommand,
  cloudInstallScript,
  cloudSettingsCheckCommand,
  cloudSettingsFile,
  cloudSettingsUploadCommand,
  cloudUninstallScript,
  cloudUploadCommand,
  npdLoginCommand,
  receiptResolveCommand,
  waitlistExportCommand,
} from '../src/relay-deploy/cloud-scripts.ts';
import { packCloud } from '../src/relay-deploy/relay-package.ts';
import { installScript, runRemoteScriptCommand } from '../src/relay-deploy/remote-scripts.ts';

const deployFolder = fileURLToPath(new URL('../../../deploy/cloud/', import.meta.url));
const templateFolder = fileURLToPath(new URL('../src/relay-deploy/templates/', import.meta.url));
const domain = 'cloud.example.com';
const host = '203.0.113.10';
const release = '20261205120000-0123456789ab';
const backupPath = '/root/tracker-cloud-backup-20261205120000.tar.gz';
const scriptRunTimeoutMs = 20_000;

const answers = [
  'smtp.example.com',
  '465',
  'mailer',
  'smtp-pa$$word-secret',
  'Tabline <noreply@example.com>',
  '123456',
  'live_yookassa-secret-key',
  'n',
  'y',
  'owner@example.com',
  'Иванов Иван Иванович',
  '771234567890',
];
const secrets = ['smtp-pa$$word-secret', 'live_yookassa-secret-key'];

const ownPaths = [
  '/opt/tracker-cloud',
  '/var/lib/tracker-cloud',
  '/etc/tracker-cloud',
  '/etc/systemd/system/tracker-cloud.service',
  '/etc/nginx/sites-available/tracker-cloud.conf',
  '/etc/nginx/sites-enabled/tracker-cloud.conf',
  '/var/log/nginx/tracker-cloud.',
  '/var/www/tracker-cloud-acme',
  '/run/tracker-cloud.lock',
  '/root/tracker-cloud-backup-',
  '/dev/null',
];
const ownPathVariables = new Set([
  'root',
  'state',
  'settings',
  'signing_key',
  'site',
  'enabled',
  'node_dir',
  'release_dir',
  'download',
  'old',
  'node_version',
  'release',
  'current_step',
  'page',
  'archive',
  'contents',
  'backup',
]);
const mutatingCommand =
  /^\s*(?:if\s+!?\s*)?(rm|mv|ln|install|chown|chmod|cp|mkdir|tar|userdel|useradd|openssl genpkey)\b/;

function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'tabline-cloud-deploy-'));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

function template(name: string): string {
  return readFileSync(join(templateFolder, name), 'utf8');
}

interface SshCall {
  readonly args: string[];
  readonly stdin: string;
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly calls: SshCall[];
}

function runScript(
  name: string,
  args: string[],
  options: {
    settingsState?: string;
    input?: string;
    archive?: string;
    backupFails?: boolean;
    cwd?: string;
  } = {},
): Run {
  const folder = tempFolder();
  const bin = join(folder, 'bin');
  const record = join(folder, 'calls');
  mkdirSync(bin);
  mkdirSync(record);
  writeFileSync(
    join(bin, 'ssh'),
    `#!/usr/bin/env bash
set -euo pipefail
call=$(ls "${record}" | wc -l)
printf '%s\\n' "$@" > "${record}/$call.args"
cat > "${record}/$call.stdin"
case "\${@: -1}" in
  *'echo present'*) echo "${options.settingsState ?? 'absent'}" ;;
  *CLOUD_PUBLIC_URL*) echo "${domain}" ;;
  'cat -- '*) cat "${options.archive ?? '/dev/null'}" ;;
esac
if grep -q '^step Backup$' "${record}/$call.stdin"; then
  if [ "${String(options.backupFails ?? false)}" = true ]; then
    echo "::fail Backup tar failed"
    exit 1
  fi
  echo "::backup ${backupPath}"
fi
`,
  );
  chmodSync(join(bin, 'ssh'), 0o755);
  const result = spawnSync('bash', [join(deployFolder, name), ...args], {
    encoding: 'utf8',
    cwd: options.cwd ?? folder,
    input: options.input ?? '',
    env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` },
  });
  const calls = readdirSync(record)
    .filter((file) => file.endsWith('.args'))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
    .map((file) => ({
      args: readFileSync(join(record, file), 'utf8').trimEnd().split('\n'),
      stdin: readFileSync(join(record, file.replace('.args', '.stdin')), 'utf8'),
    }));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls };
}

function outsideOwnFiles(text: string): string[] {
  const literalPaths = [...text.matchAll(/(?<![\w.$}])\/[\w./*:-]+/g)].map((match) => match[0]);
  const variables = [...text.matchAll(/\$\{?(\w+)/g)].map((match) => match[1] ?? '');
  return [
    ...literalPaths.filter(
      (path) =>
        !ownPaths.some((own) => path.startsWith(own)) &&
        path !== '/usr/sbin/nologin' &&
        path !== '/nonexistent',
    ),
    ...variables.filter((name) => !ownPathVariables.has(name)).map((name) => `$${name}`),
  ];
}

function pathsOutsideOwnFiles(script: string): string[] {
  return script.split('\n').flatMap((line) => {
    if (/^\s*cp -a "\$relay_node" /.test(line)) return [];
    const touched = mutatingCommand.test(line)
      ? [line]
      : [...line.matchAll(/(?<![2&])>\s*("[^"]*"|[^\s;|&]+)/g)].map((match) => match[1] ?? '');
    return touched.flatMap(outsideOwnFiles).map((finding) => `${finding} in: ${line.trim()}`);
  });
}

function reloadsWithoutTest(script: string): string[] {
  let testedSinceReload = false;
  const findings: string[] = [];
  for (const line of script.split('\n')) {
    const reloadAt = line.indexOf('systemctl reload nginx');
    const testAt = line.indexOf('nginx -t');
    if (testAt !== -1 && (reloadAt === -1 || testAt < reloadAt)) testedSinceReload = true;
    if (reloadAt !== -1) {
      if (!testedSinceReload) findings.push(line.trim());
      testedSinceReload = false;
    }
  }
  return findings;
}

function bashAccepts(script: string): boolean {
  return spawnSync('bash', ['-n'], { input: script }).status === 0;
}

const installRemote = () => cloudInstallScript({ domain, release });

describe('the cloud deploy templates', () => {
  it('run the cloud as its own user with the same hardening as the relay and 256 MB at most', () => {
    const unit = template('tracker-cloud.service').split('\n');
    for (const directive of [
      'User=tracker-cloud',
      'EnvironmentFile=/etc/tracker-cloud/env',
      'ExecStart=/opt/tracker-cloud/node/bin/node /opt/tracker-cloud/app/src/main.ts',
      'ReadWritePaths=/var/lib/tracker-cloud',
      'MemoryMax=256M',
    ]) {
      expect(unit).toContain(directive);
    }
    const hardening = (text: string) =>
      text.split('\n').filter((line) => /^(No|Protect|Private|Restrict)/.test(line));
    expect(hardening(template('tracker-cloud.service'))).toEqual(
      hardening(template('tracker-relay.service')),
    );
  });

  it('proxy HTTPS to the cloud on the loopback with the real address, a 64k body cap and HSTS', () => {
    const https = template('cloud-nginx-https.conf');
    for (const line of [
      'proxy_pass http://127.0.0.1:4700;',
      'proxy_set_header X-Real-IP $remote_addr;',
      'client_max_body_size 64k;',
      'add_header Strict-Transport-Security "max-age=31536000" always;',
      'error_log /var/log/nginx/tracker-cloud.error.log crit;',
      'access_log /var/log/nginx/tracker-cloud.access.log tracker_cloud;',
    ]) {
      expect(https).toContain(line);
    }
    expect(template('cloud-nginx-common.conf')).toContain(
      '"$request_method $uri $server_protocol"',
    );
    expect(template('cloud-nginx-common.conf')).not.toContain('$request_uri');
  });

  it('keep scripts and templates free of comments', () => {
    for (const name of [
      'cloud-install.sh',
      'cloud-uninstall.sh',
      'tracker-cloud.service',
      'cloud-nginx-common.conf',
      'cloud-nginx-http.conf',
      'cloud-nginx-https.conf',
    ]) {
      for (const line of template(name).split('\n')) expect(line.trimStart()).not.toMatch(/^#/);
    }
    for (const name of ['install.sh', 'uninstall.sh']) {
      const lines = readFileSync(join(deployFolder, name), 'utf8').split('\n');
      expect(lines[0]).toBe('#!/usr/bin/env bash');
      for (const line of lines.slice(1)) expect(line.trimStart()).not.toMatch(/^#/);
    }
  });
});

describe('the cloud settings file', () => {
  it('holds the answers with secrets quoted, and the fixed paths of the server', () => {
    expect(cloudSettingsFile(domain, answers)).toBe(
      [
        'CLOUD_HOST=127.0.0.1',
        'CLOUD_PORT=4700',
        'CLOUD_STATE_DIR=/var/lib/tracker-cloud',
        `CLOUD_PUBLIC_URL=https://${domain}`,
        'CLOUD_SIGNING_KEY=/var/lib/tracker-cloud/signing-key.pem',
        'CLOUD_PAGES_DIR=/etc/tracker-cloud/pages',
        "SMTP_HOST='smtp.example.com'",
        'SMTP_PORT=465',
        "SMTP_USER='mailer'",
        "SMTP_PASSWORD='smtp-pa$$word-secret'",
        "SMTP_FROM='Tabline <noreply@example.com>'",
        "YOOKASSA_SHOP_ID='123456'",
        "YOOKASSA_SECRET_KEY='live_yookassa-secret-key'",
        'YOOKASSA_TEST=false',
        'NPD_ENABLED=true',
        "CLOUD_OWNER_EMAIL='owner@example.com'",
        "CLOUD_OWNER_NAME='Иванов Иван Иванович'",
        'CLOUD_OWNER_INN=771234567890',
        '',
      ].join('\n'),
    );
  });

  it('defaults to port 587, a test shop and no receipts, and leaves out what is empty', () => {
    const minimal = [...answers];
    minimal[1] = '';
    minimal[2] = '';
    minimal[3] = '';
    minimal[5] = '';
    minimal[6] = '';
    minimal[7] = '';
    minimal[8] = '';
    const file = cloudSettingsFile(domain, minimal);
    expect(file).toContain('SMTP_PORT=587\n');
    expect(file).toContain('YOOKASSA_TEST=true\n');
    expect(file).toContain('NPD_ENABLED=false\n');
    expect(file).not.toMatch(/SMTP_USER|SMTP_PASSWORD|YOOKASSA_SHOP_ID|YOOKASSA_SECRET_KEY/);
  });

  it('checks each answer as it is given', () => {
    const upTo = (index: number, value: string) => [...answers.slice(0, index), value];
    expect(checkCloudAnswer(4, upTo(4, 'noreply'))).toMatch(/Sender address.*give an address/);
    expect(checkCloudAnswer(4, upTo(4, 'Tabline <noreply@example.com>'))).toBeNull();
    expect(checkCloudAnswer(9, upTo(9, 'Owner <owner@example.com>'))).toMatch(/give one address/);
    expect(checkCloudAnswer(0, upTo(0, 'smtp example'))).toMatch(/host name/);
    expect(checkCloudAnswer(5, upTo(5, 'shop-1'))).toMatch(/digits of the shop id/);
    expect(checkCloudAnswer(3, [...answers.slice(0, 2), '', 'secret'])).toMatch(/or neither/);
    expect(checkCloudAnswer(8, upTo(8, 'yes'))).toBeNull();
    expect(checkCloudAnswer(10, upTo(10, ''))).toMatch(/full name/);
  });

  it('refuses answers that would break the file or the cloud settings', () => {
    const broken = (index: number, value: string) => {
      const changed = [...answers];
      changed[index] = value;
      return () => cloudSettingsFile(domain, changed);
    };
    expect(broken(3, "it's")).toThrow(CloudAnswerInvalid);
    expect(broken(0, '')).toThrow(/SMTP host/);
    expect(broken(1, 'smtp')).toThrow(/port/);
    expect(broken(3, '')).toThrow(/SMTP user and password/);
    expect(broken(6, '')).toThrow(/shop id and the secret key/);
    expect(broken(7, 'maybe')).toThrow(/y or n/);
    expect(broken(11, '123')).toThrow(/INN/);
    expect(() => cloudSettingsFile('not a domain', answers)).toThrow(/domain/);
  });
});

describe('installing the cloud', { timeout: scriptRunTimeoutMs }, () => {
  it('prints every remote command in a dry run, asks nothing and sends nothing', () => {
    const run = runScript('install.sh', ['--dry-run', host, domain]);
    expect(run.status).toBe(0);
    expect(run.calls).toEqual([]);
    expect(run.stdout).toContain(`Would run: ssh root@${host} '${cloudSettingsCheckCommand}'`);
    expect(run.stdout).toContain(cloudSettingsUploadCommand);
    expect(run.stdout).toContain(`'${cloudUploadCommand}' < cloud tarball`);
    expect(run.stdout).toContain(installRemote().split('\n').slice(4, 12).join('\n'));
    expect(run.stderr).not.toContain('SMTP host');
  });

  it('asks for the settings on a first install and sends them over stdin only', () => {
    const run = runScript('install.sh', ['--key', '/keys/cloud', '--port', '2222', host, domain], {
      input: `${answers.join('\n')}\n`,
    });
    expect(run.status).toBe(0);
    const target = ['-i', '/keys/cloud', '-p', '2222', `root@${host}`];
    expect(run.calls.map((call) => call.args)).toEqual([
      [...target, cloudSettingsCheckCommand],
      [...target, cloudSettingsUploadCommand],
      [...target, cloudUploadCommand],
      [...target, runRemoteScriptCommand],
    ]);
    expect(run.calls[0]?.stdin).toBe('');
    expect(run.calls[1]?.stdin).toBe(cloudSettingsFile(domain, answers));
    expect(run.stderr).toContain('SMTP password (empty for none): ');
    for (const secret of secrets) {
      expect(run.stdout).not.toContain(secret);
      expect(run.stderr).not.toContain(secret);
      for (const call of run.calls) expect(call.args.join(' ')).not.toContain(secret);
      expect(run.calls[3]?.stdin).not.toContain(secret);
    }
    expect(run.stdout).toContain(`ssh -i /keys/cloud -p 2222 -t root@${host} '${npdLoginCommand}'`);
  });

  it('keeps the settings of an earlier install and asks nothing', () => {
    const run = runScript('install.sh', [host, domain], { settingsState: 'present', input: '' });
    expect(run.status).toBe(0);
    expect(run.calls.map((call) => call.args.at(-1))).toEqual([
      cloudSettingsCheckCommand,
      cloudUploadCommand,
      runRemoteScriptCommand,
    ]);
    expect(run.stderr).toContain('only the app is updated');
  });

  it('asks again for an answer that is refused, and sends only the corrected settings', () => {
    const typed = [
      ...answers.slice(0, 4),
      'not an address',
      ...answers.slice(4, 9),
      'owner',
      ...answers.slice(9, 11),
      '42',
      answers[11],
    ];
    const run = runScript('install.sh', [host, domain], { input: `${typed.join('\n')}\n` });
    expect(run.status).toBe(0);
    expect(run.stderr).toContain(
      'Sender address, like Tabline <noreply@example.com>: give an address',
    );
    expect(run.stderr).toContain('Owner email for alerts and the legal pages: give one address');
    expect(run.stderr).toContain('Owner INN for the legal pages: give 10 or 12 digits');
    expect(run.calls[1]?.stdin).toBe(cloudSettingsFile(domain, answers));
  });

  it('sends nothing when the answers end before the questions do', () => {
    const run = runScript('install.sh', [host, domain], {
      input: `${answers.slice(0, 11).join('\n')}\n42\n`,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('the answers ended early; nothing was sent');
    expect(run.calls).toHaveLength(1);
  });

  it('keeps a secret exactly as typed, spaces included', () => {
    const spaced = [...answers];
    spaced[3] = '  pass word  ';
    const run = runScript('install.sh', [host, domain], { input: `${spaced.join('\n')}\n` });
    expect(run.status).toBe(0);
    expect(run.calls[1]?.stdin).toContain("SMTP_PASSWORD='  pass word  '\n");
  });

  it('refuses a host, domain or port that is not plain, before packing or connecting', () => {
    for (const args of [
      ['bad host;rm', domain],
      [host, 'bad domain'],
      ['--port', '70000', host, domain],
    ]) {
      const run = runScript('install.sh', args);
      expect(run.status).toBe(2);
      expect(run.calls).toEqual([]);
    }
  });

  it('packs the cloud with its code and the page drafts', async () => {
    const folder = tempFolder();
    const tarball = join(folder, 'cloud.tgz');
    await packCloud(tarball);
    const listing = spawnSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).stdout;
    for (const file of [
      './package.json',
      './src/main.ts',
      './pages/offer.md',
      './pages/privacy.md',
    ]) {
      expect(listing.split('\n')).toContain(file);
    }
    expect(listing).not.toContain('test/');
  });

  it('packs the cloud under a root folder the cloud user can enter', async () => {
    const folder = tempFolder();
    const tarball = join(folder, 'cloud.tgz');
    await packCloud(tarball);
    const verbose = spawnSync('tar', ['-tvzf', tarball], { encoding: 'utf8' }).stdout;
    const root = verbose.split('\n').find((line) => line.endsWith(' ./'));
    expect(root?.startsWith('drwxr-xr-x')).toBe(true);
  });
});

describe('the script the cloud install runs on the server', () => {
  it('parses as bash, touches only its own paths and tests nginx before every reload', () => {
    const script = installRemote();
    expect(bashAccepts(script)).toBe(true);
    expect(pathsOutsideOwnFiles(script)).toEqual([]);
    expect(reloadsWithoutTest(script)).toEqual([]);
  });

  it('marks every step in order, takes its own lock first and finishes with done', () => {
    const script = installRemote();
    const steps = [...script.matchAll(/^step (\w+)$/gm)].map((match) => match[1]);
    expect(steps).toEqual([...cloudDeploySteps]);
    const lock = script.indexOf('exec 9>/run/tracker-cloud.lock');
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(script.indexOf('step Node'));
    expect(script.trimEnd().endsWith('echo "::done"')).toBe(true);
  });

  it('puts the settings in place only when there are none yet, readable by root alone', () => {
    const script = installRemote();
    expect(script).toMatch(
      /if \[ -f "\$settings\/env" \]; then\s+rm -f "\$settings\/env\.new"\s+else\s+chown root:root "\$settings\/env\.new"\s+chmod 0600 "\$settings\/env\.new"\s+mv -f "\$settings\/env\.new" "\$settings\/env"\s+fi/,
    );
  });

  it('generates the signing key only when there is none, owned by the cloud user alone', () => {
    const script = installRemote();
    expect(script).toContain('signing_key=/var/lib/tracker-cloud/signing-key.pem');
    expect(script).toMatch(
      /if \[ ! -f "\$signing_key" \]; then[\s\S]*openssl genpkey -algorithm ed25519 -out "\$signing_key\.next"[\s\S]*chown tracker-cloud:tracker-cloud "\$signing_key\.next"\s+chmod 0600 "\$signing_key\.next"\s+mv -f "\$signing_key\.next" "\$signing_key"\s+fi/,
    );
    expect(script).toContain('openssl pkey -in "$signing_key" -pubout');
  });

  it('leaves the release readable by the cloud user and writable by root alone', () => {
    expect(installRemote()).toContain('chmod -R u=rwX,go=rX "$release_dir.partial"');
  });

  it('installs the page drafts only where the owner has no page yet', () => {
    expect(installRemote()).toContain(
      'if [ ! -f "$settings/pages/$page.md" ]; then\n    install -m 0644 -o root -g root "$release_dir/pages/$page.md" "$settings/pages/$page.md"',
    );
  });

  it('carries no secret and waits for the cloud on the loopback and through HTTPS', () => {
    const script = installRemote();
    expect(script).not.toMatch(/SMTP_PASSWORD|YOOKASSA_SECRET_KEY/);
    expect(script).toContain('wait_for http://127.0.0.1:4700/v1/public-key');
    expect(script).toContain('wait_for "https://$domain/v1/public-key"');
  });
});

describe('the cloud next to a relay on one server', () => {
  it('uses its own user, lock, port, site, log format, state and settings', () => {
    const cloud = installRemote();
    const relay = installScript({ domain: 'relay.example.com', release, announceSecret: false });
    for (const [relayPart, cloudPart] of [
      ['/run/tracker-relay.lock', '/run/tracker-cloud.lock'],
      ['127.0.0.1:4600', '127.0.0.1:4700'],
      ['sites-available/tracker-relay.conf', 'sites-available/tracker-cloud.conf'],
      ['log_format tracker_relay ', 'log_format tracker_cloud '],
      ['/var/lib/tracker-relay', '/var/lib/tracker-cloud'],
      ['/etc/tracker-relay', '/etc/tracker-cloud'],
      ['useradd --system', 'useradd --system'],
    ] as const) {
      expect(relay).toContain(relayPart);
      expect(cloud).toContain(cloudPart);
    }
    expect(cloud).not.toContain('tracker_relay');
    expect(cloud).not.toContain('tracker_relay_connection');
    expect(relay).not.toContain('tracker-cloud');
  });

  it('takes Node from the relay when the relay already downloaded it', () => {
    const cloud = installRemote();
    expect(cloud).toContain('relay_node=/opt/tracker-relay/node-$node_version-linux-x64');
    expect(cloud).toMatch(
      /if \[ -x "\$relay_node\/bin\/node" \]; then\s+cp -a "\$relay_node" "\$download\/node-\$node_version-linux-x64"\s+else\s+curl /,
    );
  });
});

describe('the commands the owner runs on the server', () => {
  it('are the same in the deploy and in the cloud messages, and use the installed Node and app', () => {
    expect(npdLoginCommand).toBe(cloudNpdLoginCommand);
    expect(receiptResolveCommand).toBe(cloudReceiptResolveCommand);
    expect(waitlistExportCommand).toBe(cloudWaitlistExportCommand);
    expect(npdLoginCommand).toBe(
      'runuser -u tracker-cloud -- /opt/tracker-cloud/node/bin/node /opt/tracker-cloud/app/src/npd-login-cli.ts',
    );
  });
});

describe('uninstalling the cloud', { timeout: scriptRunTimeoutMs }, () => {
  it('removes its unit, site, app and user but keeps the database, key, settings and certificate', () => {
    const script = cloudUninstallScript({ purge: false });
    expect(bashAccepts(script)).toBe(true);
    expect(pathsOutsideOwnFiles(script)).toEqual([]);
    expect(reloadsWithoutTest(script)).toEqual([]);
    expect(script).toContain('purge=false');
    expect(script).toContain('rm -rf /opt/tracker-cloud');
    expect(script).toContain('userdel tracker-cloud');
    const run = runScript('uninstall.sh', [host]);
    expect(run.status).toBe(0);
    expect(run.calls.at(-1)?.stdin).toBe(script);
  });

  it('gives the kept state to root before deleting the user, so no later user inherits it', () => {
    const script = cloudUninstallScript({ purge: false });
    const chown = script.indexOf('chown -R root:root /var/lib/tracker-cloud');
    expect(chown).toBeGreaterThan(-1);
    expect(chown).toBeLessThan(script.indexOf('userdel tracker-cloud'));
  });

  it('purges only after the owner typed the domain and a checked copy of the backup is here', () => {
    const cwd = tempFolder();
    const archive = join(tempFolder(), 'backup.tar.gz');
    spawnSync('tar', ['-czf', archive, '-C', templateFolder, 'cloud-backup.sh']);
    const run = runScript('uninstall.sh', ['--purge', '--port', '2222', host], {
      input: `${domain}\n`,
      archive,
      cwd,
    });
    expect(run.status).toBe(0);
    const target = ['-p', '2222', `root@${host}`];
    expect(run.calls.map((call) => call.args)).toEqual([
      [...target, cloudDomainCommand],
      [...target, runRemoteScriptCommand],
      [...target, `cat -- ${backupPath}`],
      [...target, runRemoteScriptCommand],
    ]);
    expect(run.calls[1]?.stdin).toBe(cloudBackupScript());
    const script = run.calls[3]?.stdin ?? '';
    expect(script).toBe(cloudUninstallScript({ purge: true, backup: backupPath }));
    expect(script).toContain(
      'rm -rf /var/lib/tracker-cloud /etc/tracker-cloud /var/www/tracker-cloud-acme',
    );
    expect(script).toContain('certbot delete --cert-name "$domain" --non-interactive');
    const copy = join(cwd, 'tracker-cloud-backup-20261205120000.tar.gz');
    expect(statSync(copy).mode & 0o777).toBe(0o600);
    expect(run.stdout).toContain(`Backup: ${backupPath} on the server, and ${copy} here.`);
  });

  it('removes nothing when the typed domain differs', () => {
    const run = runScript('uninstall.sh', ['--purge', host], { input: 'other.example.com\n' });
    expect(run.status).toBe(1);
    expect(run.calls.map((call) => call.args.at(-1))).toEqual([cloudDomainCommand]);
    expect(run.stderr).toContain('nothing was removed');
  });

  it('removes nothing when the backup fails on the server', () => {
    const run = runScript('uninstall.sh', ['--purge', host], {
      input: `${domain}\n`,
      backupFails: true,
    });
    expect(run.status).toBe(1);
    expect(run.calls).toHaveLength(2);
    expect(run.stderr).toContain('the backup failed; nothing was removed');
    expect(run.stderr).toContain('Start it again with:');
  });

  it('removes nothing when the copy here is not a readable archive', () => {
    const garbage = join(tempFolder(), 'garbage');
    writeFileSync(garbage, 'not an archive');
    const cwdOfGarbage = tempFolder();
    const run = runScript('uninstall.sh', ['--purge', host], {
      input: `${domain}\n`,
      archive: garbage,
      cwd: cwdOfGarbage,
    });
    expect(run.status).toBe(1);
    expect(run.calls).toHaveLength(3);
    expect(run.stderr).toContain('The cloud is stopped.');
    expect(run.stderr).toContain(`The backup is on the server in ${backupPath}.`);
    expect(run.stderr).toContain(
      `Start the cloud again with: ssh root@${host} 'systemctl start tracker-cloud.service'`,
    );
    expect(readdirSync(cwdOfGarbage)).toEqual([]);
  });

  it('purges without a backup only when told so with --no-backup', () => {
    const run = runScript('uninstall.sh', ['--purge', '--no-backup', host], {
      input: `${domain}\n`,
    });
    expect(run.status).toBe(0);
    expect(run.calls.map((call) => call.args.at(-1))).toEqual([
      cloudDomainCommand,
      runRemoteScriptCommand,
    ]);
    expect(run.calls[1]?.stdin).toBe(cloudUninstallScript({ purge: true, backup: null }));
    expect(runScript('uninstall.sh', ['--no-backup', host]).status).toBe(2);
  });

  it('checks the backup on the server before removing anything', () => {
    const script = cloudUninstallScript({ purge: true, backup: backupPath });
    expect(script).toContain(`backup=${backupPath}`);
    const check = script.indexOf('[ ! -s "$backup" ]');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(script.search(/^\s*(rm|systemctl disable)/m));
    expect(() =>
      cloudUninstallScript({ purge: true, backup: '/var/lib/tracker-cloud/x' }),
    ).toThrow();
  });

  it('backs up the stopped cloud outside every purged path, private to root, and reads it back', () => {
    const script = cloudBackupScript();
    expect(bashAccepts(script)).toBe(true);
    expect(pathsOutsideOwnFiles(script)).toEqual([]);
    const stop = script.indexOf('systemctl stop tracker-cloud.service');
    const pack = script.indexOf('tar -czf "$archive.partial" -C /');
    const check = script.indexOf('tar -tzf "$archive.partial"');
    const announce = script.indexOf('echo "::backup $archive"');
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeLessThan(pack);
    expect(pack).toBeLessThan(check);
    expect(check).toBeLessThan(announce);
    expect(script).toContain('umask 077');
    expect(script).toContain('chmod 0600 "$archive.partial"');
    expect(script).toContain('archive=/root/tracker-cloud-backup-$(date -u +%Y%m%d%H%M%S).tar.gz');
    expect(script).toContain('contents=(var/lib/tracker-cloud)');
    expect(script).toContain('contents+=(etc/tracker-cloud/pages)');
    expect(script).not.toContain('/etc/tracker-cloud/env');
    expect(script).not.toMatch(/^\s*rm -rf/m);
  });

  it('describes the backup in a dry run of a purge', () => {
    const run = runScript('uninstall.sh', ['--purge', '--dry-run', host]);
    expect(run.status).toBe(0);
    expect(run.calls).toEqual([]);
    expect(run.stdout).toContain('type that domain to confirm');
    expect(run.stdout).toContain('/root/tracker-cloud-backup-<UTC time>.tar.gz');
    expect(run.stdout).toContain('step Backup');
  });

  it('prints the removal in a dry run and sends nothing', () => {
    const run = runScript('uninstall.sh', ['--dry-run', host]);
    expect(run.status).toBe(0);
    expect(run.calls).toEqual([]);
    expect(run.stdout).toContain('userdel tracker-cloud');
  });
});
