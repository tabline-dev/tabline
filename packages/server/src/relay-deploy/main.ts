import { writeFileSync } from 'node:fs';
import { packRelay } from './relay-package.ts';
import {
  installScript,
  releaseNameOf,
  runRemoteScriptCommand,
  uninstallScript,
  uploadCommand,
} from './remote-scripts.ts';
import { isDomainName } from './server-fields.ts';

const usage = [
  'usage: main.ts install DOMAIN TARBALL SCRIPT',
  '       main.ts uninstall true|false SCRIPT',
  '       main.ts upload-command | run-command',
].join('\n');

function refuse(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

const [command, ...args] = process.argv.slice(2);

if (command === 'install' && args.length === 3) {
  const [typedDomain = '', tarball = '', script = ''] = args;
  const domain = typedDomain.toLowerCase();
  if (!isDomainName(domain)) refuse(`install.sh: ${typedDomain} is not a domain name`);
  const { sha256 } = await packRelay(tarball);
  const release = releaseNameOf(sha256, new Date());
  writeFileSync(script, installScript({ domain, release, announceSecret: true }));
} else if (command === 'uninstall' && args.length === 2 && /^(true|false)$/.test(args[0] ?? '')) {
  writeFileSync(args[1] ?? '', uninstallScript({ purge: args[0] === 'true' }));
} else if (command === 'upload-command' && args.length === 0) {
  process.stdout.write(`${uploadCommand}\n`);
} else if (command === 'run-command' && args.length === 0) {
  process.stdout.write(`${runRemoteScriptCommand}\n`);
} else {
  refuse(usage);
}
