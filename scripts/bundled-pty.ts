import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const bundledPackages = ['node-pty', 'node-addon-api'] as const;

const newestAllowedGlibc = [2, 34] as const;

const ptyFiles = [
  'LICENSE',
  'README.md',
  'binding.gyp',
  'lib',
  'package.json',
  'prebuilds/darwin-arm64',
  'prebuilds/darwin-x64',
  'scripts',
  'src',
];

const loadThePrebuiltModule = `const { join } = require('node:path');

if (process.env.npm_config_build_from_source === 'true') process.exit(1);
try {
  require(join(__dirname, '..', 'prebuilds', \`\${process.platform}-\${process.arch}\`, 'pty.node'));
} catch {
  process.exit(1);
}
`;

export function bundlePty(repositoryRoot: string, output: string): void {
  const fromServer = createRequire(join(repositoryRoot, 'packages/server/package.json'));
  const pty = dirname(fromServer.resolve('node-pty/package.json'));
  const addonApi = dirname(createRequire(join(pty, 'package.json')).resolve('node-addon-api'));
  const bundledPty = join(output, 'node_modules/node-pty');
  for (const path of ptyFiles) {
    cpSync(join(pty, path), join(bundledPty, path), {
      recursive: true,
      filter: (source) => !/\.(test\.js|map)$/.test(source),
    });
  }
  cpSync(addonApi, join(output, 'node_modules/node-addon-api'), { recursive: true });
  writeFileSync(join(bundledPty, 'scripts/prebuild.js'), loadThePrebuiltModule);
  const built = join(pty, 'build/Release/pty.node');
  if (process.platform !== 'linux' || !existsSync(built)) return;
  const prebuilt = join(bundledPty, 'prebuilds', `linux-${process.arch}`);
  mkdirSync(prebuilt, { recursive: true });
  cpSync(built, join(prebuilt, 'pty.node'));
  chmodSync(join(prebuilt, 'pty.node'), 0o755);
}

export function glibcNeededBy(binary: string): readonly [number, number] {
  const versions = [...readFileSync(binary, 'latin1').matchAll(/GLIBC_(\d+)\.(\d+)/g)].map(
    (match): [number, number] => [Number(match[1]), Number(match[2])],
  );
  return versions.reduce((newest, next) => (isNewer(next, newest) ? next : newest), [0, 0]);
}

export function refuseUnreleasablePty(output: string): void {
  const binary = join(output, 'node_modules/node-pty/prebuilds/linux-x64/pty.node');
  if (!existsSync(binary)) throw new Error('Pack the release on Linux x64, with node-pty built');
  const needed = glibcNeededBy(binary);
  if (isNewer(needed, newestAllowedGlibc)) {
    throw new Error(
      `The built pty.node needs glibc ${needed.join('.')}, newer than ${newestAllowedGlibc.join('.')}`,
    );
  }
}

function isNewer(left: readonly [number, number], right: readonly [number, number]): boolean {
  return left[0] === right[0] ? left[1] > right[1] : left[0] > right[0];
}
