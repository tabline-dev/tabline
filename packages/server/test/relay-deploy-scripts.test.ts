import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { packRelay, relayBuildVersion } from '../src/relay-deploy/relay-package.ts';
import {
  checkScript,
  deploySteps,
  installScript,
  removeSteps,
  runRemoteScriptCommand,
  uninstallScript,
} from '../src/relay-deploy/remote-scripts.ts';

const deployFolder = fileURLToPath(new URL('../../../deploy/relay/', import.meta.url));
const templateFolder = fileURLToPath(new URL('../src/relay-deploy/templates/', import.meta.url));
const scripts = ['install.sh', 'uninstall.sh'];
const runCommand = runRemoteScriptCommand;
const templates = [
  'tracker-relay.service',
  'nginx-common.conf',
  'nginx-http.conf',
  'nginx-https.conf',
  'run-remote-script',
  'install.sh',
  'uninstall.sh',
  'check.sh',
];
const domain = 'relay.example.com';
const host = '203.0.113.10';

const ownPaths = [
  '/opt/tracker-relay',
  '/var/lib/tracker-relay',
  '/etc/tracker-relay',
  '/etc/systemd/system/tracker-relay.service',
  '/etc/nginx/sites-available/tracker-relay.conf',
  '/etc/nginx/sites-enabled/tracker-relay.conf',
  '/var/log/nginx/tracker-relay.',
  '/var/www/tracker-relay-acme',
  '/run/tracker-relay.lock',
  '/dev/null',
];
const ownPathVariables = new Set([
  'root',
  'site',
  'enabled',
  'node_dir',
  'release_dir',
  'download',
  'old',
  'node_version',
  'release',
  'current_step',
]);
const mutatingCommand =
  /^\s*(?:if\s+!?\s*)?(rm|mv|ln|install|chown|chmod|cp|mkdir|tar|userdel|useradd)\b/;

function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'tabline-deploy-'));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

function template(name: string): string {
  return readFileSync(join(templateFolder, name), 'utf8');
}

function boardInstallScript(): string {
  return installScript({ domain, release: '20261204120000-0123456789ab', announceSecret: false });
}

interface SshCall {
  readonly args: string[];
  readonly stdin: Buffer;
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly calls: SshCall[];
}

function fakeSshFolder(): { bin: string; record: string } {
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
`,
  );
  chmodSync(join(bin, 'ssh'), 0o755);
  return { bin, record };
}

function runScript(name: string, args: string[]): Run {
  const { bin, record } = fakeSshFolder();
  const result = spawnSync('bash', [join(deployFolder, name), ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` },
  });
  const calls = readdirSync(record)
    .filter((file) => file.endsWith('.args'))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
    .map((file) => {
      const call = file.replace('.args', '');
      return {
        args: readFileSync(join(record, file), 'utf8').trimEnd().split('\n'),
        stdin: readFileSync(join(record, `${call}.stdin`)),
      };
    });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls };
}

function remoteScriptOf(run: Run): string {
  const last = run.calls.at(-1);
  expect(last?.args.at(-1)).toBe(runCommand);
  return last?.stdin.toString('utf8') ?? '';
}

function bashAccepts(script: string): boolean {
  return spawnSync('bash', ['-n'], { input: script }).status === 0;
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
    const touched = mutatingCommand.test(line)
      ? [line]
      : [...line.matchAll(/(?<![2&])>\s*("[^"]*"|[^\s;|&]+)/g)].map((match) => match[1] ?? '');
    return touched.flatMap(outsideOwnFiles).map((finding) => `${finding} in: ${line.trim()}`);
  });
}

function reloadsWithoutTest(script: string): string[] {
  const lines = script.split('\n');
  let testedSinceReload = false;
  const findings: string[] = [];
  for (const line of lines) {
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

function systemctlCalls(script: string): string[] {
  return [...script.matchAll(/(?:^|&&|;|then)\s*systemctl ([^;\n|&']+)/gm)].map((match) =>
    (match[1] ?? '').trim(),
  );
}

describe('the relay deploy templates', () => {
  it('runs the relay as its own user with the /opt node and a locked-down service', () => {
    const unit = template('tracker-relay.service');
    for (const directive of [
      'User=tracker-relay',
      'EnvironmentFile=/etc/tracker-relay/env',
      'ExecStart=/opt/tracker-relay/node/bin/node /opt/tracker-relay/app/src/main.ts',
      'Restart=on-failure',
      'NoNewPrivileges=true',
      'ProtectSystem=strict',
      'ProtectHome=true',
      'PrivateTmp=true',
      'ReadWritePaths=/var/lib/tracker-relay',
      'MemoryMax=256M',
      'WantedBy=multi-user.target',
    ]) {
      expect(unit.split('\n')).toContain(directive);
    }
  });

  it('serves the ACME challenge on port 80 and sends everything else to HTTPS', () => {
    const http = template('nginx-http.conf');
    expect(http).toContain('listen 80;');
    expect(http).toContain('server_name __DOMAIN__;');
    expect(http).toMatch(
      /location \/\.well-known\/acme-challenge\/ \{\s+root \/var\/www\/tracker-relay-acme;/,
    );
    expect(http).toContain('return 301 https://__DOMAIN__$request_uri;');
  });

  it('proxies HTTPS and WebSockets to the relay on the loopback with long timeouts', () => {
    const https = template('nginx-https.conf');
    for (const directive of [
      'listen 443 ssl;',
      'server_name __DOMAIN__;',
      'ssl_certificate /etc/letsencrypt/live/__DOMAIN__/fullchain.pem;',
      'ssl_certificate_key /etc/letsencrypt/live/__DOMAIN__/privkey.pem;',
      'proxy_pass http://127.0.0.1:4600;',
      'proxy_http_version 1.1;',
      'proxy_set_header Upgrade $http_upgrade;',
      'proxy_set_header Connection $tracker_relay_connection;',
      'proxy_set_header Host $host;',
      'proxy_set_header X-Real-IP $remote_addr;',
      'proxy_set_header X-Forwarded-For $remote_addr;',
      'proxy_set_header X-Forwarded-Proto https;',
      'proxy_read_timeout 3600s;',
      'proxy_send_timeout 3600s;',
      'client_max_body_size 25m;',
      'add_header Strict-Transport-Security "max-age=31536000" always;',
      'proxy_buffering on;',
    ]) {
      expect(https).toContain(directive);
    }
    expect(https).not.toContain('$proxy_add_x_forwarded_for');
    expect(https).not.toContain('$http_x_forwarded');
    expect(template('nginx-common.conf')).toMatch(
      /map \$http_upgrade \$tracker_relay_connection \{\s+default upgrade;\s+'' close;\s+\}/,
    );
  });

  it('logs requests by path only, so device tokens in the query never reach the log', () => {
    const logFormat = /log_format tracker_relay ([^;]+);/.exec(template('nginx-common.conf'))?.[1];
    expect(logFormat).toContain('$uri');
    for (const leaking of [
      '$request ',
      '$request"',
      '$request_uri',
      '$args',
      '$query_string',
      '$arg_',
      '$is_args',
      '$http_referer',
      '$http_authorization',
    ]) {
      expect(logFormat).not.toContain(leaking);
    }
    for (const site of ['nginx-http.conf', 'nginx-https.conf']) {
      const logs = template(site).match(/^\s*(access_log|error_log) .+;$/gm) ?? [];
      expect(logs.map((line) => line.trim())).toEqual([
        'access_log /var/log/nginx/tracker-relay.access.log tracker_relay;',
        'error_log /var/log/nginx/tracker-relay.error.log crit;',
      ]);
    }
  });

  it('keeps scripts and templates free of comments', () => {
    for (const [name, text] of [
      ...scripts.map((script) => [script, readFileSync(join(deployFolder, script), 'utf8')]),
      ...templates.map((name) => [name, template(name)]),
    ]) {
      const lines = (text ?? '').split('\n');
      const commentLines = lines.filter(
        (line, index) => /^\s*#/.test(line) && !(index === 0 && line.startsWith('#!')),
      );
      expect(commentLines, name).toEqual([]);
    }
  });
});

describe('the relay deploy scripts', () => {
  it('keep the compiled code of the helper they call many times in the user cache folder', () => {
    const cacheHome = tempFolder();
    const helper = fileURLToPath(new URL('../src/relay-deploy/main.ts', import.meta.url));
    const result = spawnSync(process.execPath, [helper, 'run-command'], {
      encoding: 'utf8',
      env: { PATH: process.env['PATH'], XDG_CACHE_HOME: cacheHome },
    });
    expect(result.stdout).toBe(`${runCommand}\n`);
    const cache = join(cacheHome, 'tracker', 'node-compile-cache');
    expect(readdirSync(cache, { recursive: true }).length).toBeGreaterThan(0);
  });

  it('parse as bash', () => {
    for (const name of scripts) {
      expect(spawnSync('bash', ['-n', join(deployFolder, name)]).status, name).toBe(0);
    }
  });

  it.skipIf(spawnSync('shellcheck', ['--version']).status !== 0)('pass shellcheck', () => {
    const result = spawnSync(
      'shellcheck',
      scripts.map((name) => join(deployFolder, name)),
      {
        encoding: 'utf8',
      },
    );
    expect(result.stdout).toBe('');
  });

  it('leaves the release readable by the relay user and writable by root alone', () => {
    expect(template('install.sh')).toContain('chmod -R u=rwX,go=rX "$release_dir.partial"');
  });

  it('packs a relay that starts on its own and reports the version the board expects', async () => {
    const folder = tempFolder();
    const tarball = join(folder, 'relay.tgz');
    const { sha256 } = await packRelay(tarball);
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    const app = join(folder, 'app');
    mkdirSync(app);
    expect(spawnSync('tar', ['-xzf', tarball, '-C', app]).status).toBe(0);
    expect(readdirSync(app).sort()).toEqual(['node_modules', 'package.json', 'src']);
    expect(readdirSync(join(app, 'node_modules'))).toEqual(['ws']);
    expect(readdirSync(join(app, 'src'))).not.toContain('relay.test.ts');
    const relay = spawn(process.execPath, [join(app, 'src', 'main.ts')], {
      env: {
        RELAY_PORT: '0',
        RELAY_HOST: '127.0.0.1',
        RELAY_STATE_DIR: join(folder, 'state'),
        RELAY_PUBLIC_HOST: domain,
        RELAY_ENROLL_SECRET: 'f'.repeat(64),
      },
      cwd: app,
    });
    onTestFinished(() => {
      relay.kill();
    });
    const url = await new Promise<string>((resolve, reject) => {
      let output = '';
      relay.stdout.setEncoding('utf8');
      relay.stdout.on('data', (chunk: string) => {
        output += chunk;
        const found = /on (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
        if (found?.[1] !== undefined) resolve(found[1]);
      });
      relay.once('exit', (code) => {
        reject(new Error(`the packed relay exited with ${String(code)}`));
      });
    });
    const health = await fetch(`${url}/_relay/health`);
    expect(await health.json()).toEqual({ ok: true, version: relayBuildVersion() });
    expect(relayBuildVersion()).toMatch(/^0\.1\.0\+[0-9a-f]{12}$/);
  });

  it('refuses a domain or host that is not a plain name, before packing or connecting', () => {
    for (const args of [
      [host, 'relay.example.com;reboot'],
      [host, '$(reboot)'],
      ['root@host;reboot', domain],
      [host],
    ]) {
      const run = runScript('install.sh', args);
      expect(run.status, args.join(' ')).toBe(2);
      expect(run.calls).toEqual([]);
    }
  });
});

describe('running a script on the server', () => {
  it('stores the whole script before running it, so nothing it runs can read the rest as input', () => {
    const folder = tempFolder();
    const script = [
      'if read -r line; then echo "swallowed: $line"; else echo "nothing to read"; fi',
      'echo "still running"',
    ].join('\n');
    const result = spawnSync('sh', ['-c', runCommand], {
      input: script,
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: folder },
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('nothing to read\nstill running\n');
    expect(readdirSync(folder)).toEqual([]);
  });

  it('passes on the exit status of the script', () => {
    const result = spawnSync('sh', ['-c', runCommand], { input: 'exit 7', encoding: 'utf8' });
    expect(result.status).toBe(7);
  });
});

describe('the checks on remote scripts', () => {
  it('flag a write outside the relay files and a reload without a test before it', () => {
    const straying = [
      'chown root /etc/nginx/nginx.conf',
      'cat /dev/null > "$certificate"',
      'nginx -t',
      'systemctl reload nginx',
      'systemctl reload nginx',
    ].join('\n');
    expect(pathsOutsideOwnFiles(straying)).toEqual([
      '/etc/nginx/nginx.conf in: chown root /etc/nginx/nginx.conf',
      '$certificate in: cat /dev/null > "$certificate"',
    ]);
    expect(reloadsWithoutTest(straying)).toEqual(['systemctl reload nginx']);
    expect(systemctlCalls('for tool in systemctl nginx; do\n  systemctl restart x\n')).toEqual([
      'restart x',
    ]);
  });
});

describe('installing a relay', () => {
  it('prints every remote command in a dry run and sends nothing', () => {
    const run = runScript('install.sh', ['--dry-run', host, domain]);
    expect(run.status).toBe(0);
    expect(run.calls).toEqual([]);
    expect(run.stdout).toContain(`Dry run: nothing is sent to root@${host}.`);
    expect(run.stdout).toContain('cat > /opt/tracker-relay/incoming/relay.tgz');
    const script = /<<'SCRIPT'\n([\s\S]*)\nSCRIPT\n$/.exec(run.stdout)?.[1] ?? '';
    expect(bashAccepts(script)).toBe(true);
    expect(pathsOutsideOwnFiles(script)).toEqual([]);
    expect(reloadsWithoutTest(script)).toEqual([]);
  });

  it('uploads the packed relay and runs one script on the server', () => {
    const run = runScript('install.sh', ['--key', '/keys/relay', host, domain]);
    expect(run.status).toBe(0);
    expect(run.calls).toHaveLength(2);
    const [upload, install] = run.calls;
    expect(upload?.args).toEqual([
      '-i',
      '/keys/relay',
      `root@${host}`,
      'install -d -m 0700 /opt/tracker-relay/incoming && cat > /opt/tracker-relay/incoming/relay.tgz',
    ]);
    expect(upload?.stdin.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
    expect(install?.args).toEqual(['-i', '/keys/relay', `root@${host}`, runCommand]);
  });

  it('touches only its own paths on the server and tests nginx before every reload', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    expect(bashAccepts(script)).toBe(true);
    expect(pathsOutsideOwnFiles(script)).toEqual([]);
    expect(reloadsWithoutTest(script)).toEqual([]);
    expect(script).toContain('root=/opt/tracker-relay');
    expect(script).toContain('site=/etc/nginx/sites-available/tracker-relay.conf');
    expect(script).toContain('enabled=/etc/nginx/sites-enabled/tracker-relay.conf');
    for (const call of systemctlCalls(script)) {
      expect(call).toMatch(
        /^(daemon-reload|enable tracker-relay\.service|restart tracker-relay\.service|reload nginx)$/,
      );
    }
  });

  it('takes the new site back when nginx refuses it, and stops before reloading', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    expect(script).toMatch(
      /if ! nginx -t; then\s+if \[ -f "\$site\.previous" \]; then\s+mv -f "\$site\.previous" "\$site"\s+else\s+rm -f "\$enabled" "\$site"\s+fi\s+fail /,
    );
  });

  it('downloads Node 24 once and checks it against the official checksums', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    expect(script).toContain('node_version=v24.18.0');
    expect(script).toContain('if [ ! -x "$node_dir/bin/node" ]; then');
    expect(script).toContain('https://nodejs.org/dist/$node_version/SHASUMS256.txt');
    expect(script).toContain('sha256sum --check --strict -');
    expect(script).toContain('mv -Tf "$root/node.next" "$root/node"');
  });

  it('switches the app to a new release folder in one rename', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    expect(script).toMatch(/release=\d{14}-[0-9a-f]{12}/);
    expect(script).toContain('ln -sfn "$release_dir" "$root/app.next"');
    expect(script).toContain('mv -Tf "$root/app.next" "$root/app"');
  });

  it('writes the relay settings once with a generated secret it keeps on later runs', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    for (const line of [
      'RELAY_PORT=4600',
      'RELAY_HOST=127.0.0.1',
      'RELAY_STATE_DIR=/var/lib/tracker-relay',
      `RELAY_PUBLIC_HOST=$domain`,
      'RELAY_ENROLL_SECRET=$secret',
    ]) {
      expect(script.split('\n')).toContain(line);
    }
    expect(script).toContain(`domain=${domain}`);
    expect(script).toContain(
      "secret=$(sed -n 's/^RELAY_ENROLL_SECRET=//p' /etc/tracker-relay/env)",
    );
    expect(script).toContain('secret=$(openssl rand -hex 32)');
    expect(script).toContain('chmod 0600 /etc/tracker-relay/env.next');
    expect(script).toContain(
      'install -d -m 0700 -o tracker-relay -g tracker-relay /var/lib/tracker-relay',
    );
    expect(script).toContain(
      'useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --user-group tracker-relay',
    );
  });

  it('asks certbot only for this domain, only when it has no certificate, without touching nginx', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    const certbotCalls = script.split('\n').filter((line) => /^\s*certbot /.test(line));
    expect(certbotCalls.map((line) => line.trim())).toEqual([
      'certbot certonly --webroot -w /var/www/tracker-relay-acme -d "$domain" --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook \'nginx -t && systemctl reload nginx\'',
    ]);
    expect(script).not.toContain('--nginx');
    expect(script).toContain('if [ ! -f "$certificate" ]; then');
  });

  it('waits for the relay on the loopback and through HTTPS, then names the next step', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    const loopback = script.indexOf('wait_for http://127.0.0.1:4600/_relay/health');
    const public_ = script.indexOf('wait_for "https://$domain/_relay/health"');
    expect(loopback).toBeGreaterThan(script.indexOf('systemctl restart tracker-relay.service'));
    expect(public_).toBeGreaterThan(loopback);
    expect(script).toContain(
      'echo "Next, on your machine: tabline remote connect https://$domain"',
    );
    expect(script).toContain('RELAY_ENROLL_SECRET in /etc/tracker-relay/env');
  });

  it('embeds the templates with the domain filled in', () => {
    const script = remoteScriptOf(runScript('install.sh', [host, domain]));
    expect(script).not.toContain('__DOMAIN__');
    expect(script).toContain(template('tracker-relay.service').trimEnd());
    expect(script).toContain(
      template('nginx-https.conf').replaceAll('__DOMAIN__', domain).trimEnd(),
    );
  });
});

describe('uninstalling a relay', () => {
  it('removes its unit, site, app and user but keeps state, settings and certificate', () => {
    const run = runScript('uninstall.sh', [host]);
    expect(run.status).toBe(0);
    const script = remoteScriptOf(run);
    expect(bashAccepts(script)).toBe(true);
    expect(script).toContain('purge=false');
    expect(pathsOutsideOwnFiles(script)).toEqual([]);
    expect(reloadsWithoutTest(script)).toEqual([]);
    expect(script).toContain('rm -f /etc/systemd/system/tracker-relay.service');
    expect(script).toContain('rm -f "$enabled" "$site"');
    expect(script).toContain('rm -rf /opt/tracker-relay');
    expect(script).toContain('userdel tracker-relay');
    expect(script).toMatch(
      /if \[ "\$purge" = true \]; then\s+rm -rf \/var\/lib\/tracker-relay \/etc\/tracker-relay \/var\/www\/tracker-relay-acme\n/,
    );
    expect(script.indexOf('/var/www/tracker-relay-acme')).toBeGreaterThan(
      script.indexOf('if [ "$purge" = true ]'),
    );
    for (const call of systemctlCalls(script)) {
      expect(call).toMatch(/^(disable --now tracker-relay\.service|daemon-reload|reload nginx)$/);
    }
  });

  it('gives the kept state to root before deleting the user, so no later user inherits it', () => {
    const script = uninstallScript({ purge: false });
    const chown = script.indexOf('chown -R root:root /var/lib/tracker-relay');
    expect(chown).toBeGreaterThan(-1);
    expect(chown).toBeLessThan(script.indexOf('userdel tracker-relay'));
  });

  it('removes state, settings, logs and the certificate of its own domain with --purge', () => {
    const script = remoteScriptOf(runScript('uninstall.sh', ['--purge', host]));
    expect(script).toContain('purge=true');
    expect(script).toContain("domain=$(sed -n 's/^RELAY_PUBLIC_HOST=//p' /etc/tracker-relay/env)");
    expect(script).toContain('certbot delete --cert-name "$domain" --non-interactive');
  });

  it('prints the removal in a dry run and sends nothing', () => {
    const run = runScript('uninstall.sh', ['--dry-run', host]);
    expect(run.status).toBe(0);
    expect(run.calls).toEqual([]);
    expect(run.stdout).toContain('rm -rf /opt/tracker-relay');
  });
});

describe('the scripts the board runs on the server', () => {
  it('take the server lock before anything else, so a second install fails fast', () => {
    for (const script of [boardInstallScript(), uninstallScript({ purge: false })]) {
      const lockAt = script.indexOf('exec 9>/run/tracker-relay.lock');
      expect(lockAt).toBeGreaterThan(-1);
      expect(script).toContain('flock -n 9');
      expect(script).toContain('Another install is still running on the server');
      for (const first of ['nginx', 'useradd', 'install -d', 'systemctl', 'rm -']) {
        const at = script.indexOf(first, script.indexOf('::step'));
        if (at !== -1) expect(at, first).toBeGreaterThan(lockAt);
      }
    }
    expect(boardInstallScript()).toMatch(/for tool in [^;]*\bflock\b/);
  });

  it('two installs on one server cannot hold the lock together', () => {
    const folder = tempFolder();
    const lock = join(folder, 'lock');
    const holder = spawn('flock', ['-n', lock, 'sleep', '5']);
    onTestFinished(() => {
      holder.kill();
    });
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        const second = spawnSync('sh', ['-c', `exec 9>"${lock}"; flock -n 9 || exit 7`]);
        expect(second.status).toBe(7);
        resolve();
      }, 200);
    });
  });

  it('mark every install step in order and finish with done', () => {
    const script = boardInstallScript();
    expect(bashAccepts(script)).toBe(true);
    const steps = [...script.matchAll(/^step (\w+)$/gm)].map((match) => match[1]);
    expect(steps).toEqual([...deploySteps]);
    expect(script).toContain('echo "::step $1"');
    expect(script.trimEnd().endsWith('echo "::done"')).toBe(true);
    expect(script).toContain('echo "::fail $current_step $*"');
    expect(script).toContain('[ "$(id -u)" = 0 ] || fail "the install needs root; log in as root"');
    expect(script).toContain(
      'trap \'echo "::fail $current_step the command on line $LINENO failed"\' ERR',
    );
  });

  it('touch only their own paths and test nginx before every reload', () => {
    for (const script of [boardInstallScript(), uninstallScript({ purge: true })]) {
      expect(pathsOutsideOwnFiles(script)).toEqual([]);
      expect(reloadsWithoutTest(script)).toEqual([]);
    }
  });

  it('never print the enrollment secret when the board installs', () => {
    const script = boardInstallScript();
    const echoes = script.split('\n').filter((line) => /\becho\b|printf|cat\s*$/.test(line));
    expect(echoes.filter((line) => line.includes('$secret'))).toEqual([]);
    expect(script).not.toContain('tabline remote connect');
  });

  it('mark every removal step in order and finish with done', () => {
    const script = uninstallScript({ purge: false });
    expect(bashAccepts(script)).toBe(true);
    const steps = [...script.matchAll(/^step (\w+)$/gm)].map((match) => match[1]);
    expect(steps).toEqual([...removeSteps]);
    expect(script.trimEnd().endsWith('echo "::done"')).toBe(true);
  });

  it('check the server without changing anything on it', () => {
    const script = checkScript({ domain });
    expect(bashAccepts(script)).toBe(true);
    expect(script).toContain(`domain=${domain}`);
    expect(script).not.toMatch(mutatingCommand);
    for (const line of script.split('\n')) expect(line).not.toMatch(mutatingCommand);
    const checks = [...script.matchAll(/report ([\w-]+) (pass|fail)/g)].map((match) => match[1]);
    expect(new Set(checks)).toEqual(
      new Set(['root', 'programs', 'architecture', 'nginx-sites', 'domain-free']),
    );
  });

  it('refuses to render a script for a domain that is not a plain name', () => {
    for (const bad of ['relay.example.com;reboot', '$(reboot)', 'localhost', '-x.example.com']) {
      expect(() =>
        installScript({
          domain: bad,
          release: '20261204120000-0123456789ab',
          announceSecret: false,
        }),
      ).toThrow(/not a domain name/);
      expect(() => checkScript({ domain: bad })).toThrow(/not a domain name/);
    }
  });

  it('runs the stored script with its error output on the same stream', () => {
    const result = spawnSync('sh', ['-c', runCommand], {
      input: 'echo out\necho err >&2\nexit 3',
      encoding: 'utf8',
    });
    expect(result.status).toBe(3);
    expect(result.stdout).toBe('out\nerr\n');
    expect(result.stderr).toBe('');
  });
});
