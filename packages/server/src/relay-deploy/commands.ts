import { readFileSync, writeFileSync } from 'node:fs';
import {
  checkCloudAnswer,
  cloudBackupPattern,
  cloudBackupScript,
  cloudDomainCommand,
  cloudFetchBackupCommand,
  cloudInstallScript,
  cloudQuestions,
  cloudSettingsCheckCommand,
  cloudSettingsFile,
  cloudSettingsUploadCommand,
  cloudUninstallScript,
  cloudUploadCommand,
  npdLoginCommand,
  secretQuestions,
} from './cloud-scripts.ts';
import { packCloud, packRelay } from './relay-package.ts';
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
  '       main.ts cloud-install DOMAIN TARBALL SCRIPT',
  '       main.ts cloud-uninstall true|false BACKUP|none SCRIPT',
  '       main.ts cloud-backup SCRIPT | cloud-fetch-backup-command BACKUP | cloud-domain-command',
  '       main.ts cloud-settings DOMAIN < answers',
  '       main.ts cloud-check-answer INDEX < answers so far',
  '       main.ts cloud-questions | cloud-upload-command | cloud-check-command',
  '       main.ts cloud-settings-command | npd-login-command',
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
} else if (command === 'cloud-install' && args.length === 3) {
  const [typedDomain = '', tarball = '', script = ''] = args;
  const domain = typedDomain.toLowerCase();
  if (!isDomainName(domain)) refuse(`install.sh: ${typedDomain} is not a domain name`);
  const { sha256 } = await packCloud(tarball);
  const release = releaseNameOf(sha256, new Date());
  writeFileSync(script, cloudInstallScript({ domain, release }));
} else if (
  command === 'cloud-uninstall' &&
  args.length === 3 &&
  /^(true|false)$/.test(args[0] ?? '') &&
  (args[1] === 'none' || cloudBackupPattern.test(args[1] ?? ''))
) {
  const backup = args[1] === 'none' ? null : (args[1] ?? null);
  writeFileSync(args[2] ?? '', cloudUninstallScript({ purge: args[0] === 'true', backup }));
} else if (command === 'cloud-backup' && args.length === 1) {
  writeFileSync(args[0] ?? '', cloudBackupScript());
} else if (command === 'cloud-fetch-backup-command' && args.length === 1) {
  if (!cloudBackupPattern.test(args[0] ?? '')) {
    refuse(`uninstall.sh: ${args[0] ?? ''} is not a backup path`);
  }
  process.stdout.write(`${cloudFetchBackupCommand(args[0] ?? '')}\n`);
} else if (command === 'cloud-domain-command' && args.length === 0) {
  process.stdout.write(`${cloudDomainCommand}\n`);
} else if (command === 'cloud-settings' && args.length === 1) {
  const answers = readFileSync(0, 'utf8').split('\n');
  try {
    process.stdout.write(cloudSettingsFile(args[0] ?? '', answers));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    refuse(`install.sh: ${error.message}`);
  }
} else if (
  command === 'cloud-check-answer' &&
  args.length === 1 &&
  /^\d{1,2}$/.test(args[0] ?? '') &&
  Number(args[0]) < cloudQuestions.length
) {
  const problem = checkCloudAnswer(Number(args[0]), readFileSync(0, 'utf8').split('\n'));
  if (problem !== null) {
    process.stdout.write(`${problem}\n`);
    process.exit(1);
  }
} else if (command === 'cloud-questions' && args.length === 0) {
  const lines = cloudQuestions.map(
    (question, index) => `${secretQuestions.has(index) ? 'secret' : 'plain'}|${question}`,
  );
  process.stdout.write(`${lines.join('\n')}\n`);
} else if (command === 'cloud-upload-command' && args.length === 0) {
  process.stdout.write(`${cloudUploadCommand}\n`);
} else if (command === 'cloud-check-command' && args.length === 0) {
  process.stdout.write(`${cloudSettingsCheckCommand}\n`);
} else if (command === 'cloud-settings-command' && args.length === 0) {
  process.stdout.write(`${cloudSettingsUploadCommand}\n`);
} else if (command === 'npd-login-command' && args.length === 0) {
  process.stdout.write(`${npdLoginCommand}\n`);
} else {
  refuse(usage);
}
