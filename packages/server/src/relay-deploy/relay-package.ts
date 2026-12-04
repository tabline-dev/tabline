import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

export const relayPackageFolder = fileURLToPath(
  new URL('../', import.meta.resolve('@tracker/relay/protocol')),
);

interface Manifest {
  readonly version: string;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly raw: Readonly<Record<string, unknown>>;
}

interface RelayFile {
  readonly path: string;
  readonly source: string;
}

let cachedVersion: string | null = null;

export function relayBuildVersion(): string {
  cachedVersion ??= versionOf(relayFiles());
  return cachedVersion;
}

export async function packRelay(output: string): Promise<{ readonly sha256: string }> {
  const files = relayFiles();
  const stage = mkdtempSync(join(tmpdir(), 'trk-relay-pack-'));
  try {
    for (const file of files) {
      const target = join(stage, file.path);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(file.source, target);
    }
    const manifest = manifestOf(join(relayPackageFolder, 'package.json'));
    writeFileSync(
      join(stage, 'package.json'),
      `${JSON.stringify({ ...manifest.raw, version: versionOf(files) }, null, 2)}\n`,
    );
    await runFile('tar', ['-czf', output, '-C', stage, '.']);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return { sha256: createHash('sha256').update(readFileSync(output)).digest('hex') };
}

function relayFiles(): RelayFile[] {
  const manifest = manifestOf(join(relayPackageFolder, 'package.json'));
  const own = filesUnder(relayPackageFolder, 'src').map((path) => ({
    path,
    source: join(relayPackageFolder, path),
  }));
  const resolve = createRequire(join(relayPackageFolder, 'package.json'));
  const dependencies = Object.keys(manifest.dependencies).flatMap((name) => {
    const manifestPath = resolve.resolve(`${name}/package.json`);
    const folder = dirname(manifestPath);
    if (Object.keys(manifestOf(manifestPath).dependencies).length > 0) {
      throw new Error(`${name} has dependencies of its own; the relay package cannot carry them`);
    }
    return filesUnder(folder, '.').map((path) => ({
      path: join('node_modules', name, path),
      source: join(folder, path),
    }));
  });
  return [
    { path: 'package.json', source: join(relayPackageFolder, 'package.json') },
    ...own,
    ...dependencies,
  ].sort((left, right) => left.path.localeCompare(right.path));
}

function versionOf(files: readonly RelayFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path);
    hash.update('\0');
    hash.update(readFileSync(file.source));
    hash.update('\0');
  }
  const { version } = manifestOf(join(relayPackageFolder, 'package.json'));
  return `${version}+${hash.digest('hex').slice(0, 12)}`;
}

function filesUnder(root: string, folder: string): string[] {
  return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)));
}

function manifestOf(path: string): Manifest {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) throw new Error(`${path} is not a manifest`);
  const raw = parsed as Readonly<Record<string, unknown>>;
  const version = raw['version'];
  const dependencies: unknown = raw['dependencies'] ?? {};
  if (typeof version !== 'string' || typeof dependencies !== 'object' || dependencies === null) {
    throw new Error(`${path} is not a manifest`);
  }
  return { version, dependencies: dependencies as Readonly<Record<string, string>>, raw };
}
