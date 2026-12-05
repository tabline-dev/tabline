import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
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

export const cloudPackageFolder = fileURLToPath(new URL('../../../cloud/', import.meta.url));

interface PackedWorkspace {
  readonly folder: string;
  readonly contents: readonly string[];
}

const relayWorkspace: PackedWorkspace = { folder: relayPackageFolder, contents: ['src'] };
const cloudWorkspace: PackedWorkspace = { folder: cloudPackageFolder, contents: ['src', 'pages'] };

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
  cachedVersion ??= versionOf(relayWorkspace, workspaceFiles(relayWorkspace));
  return cachedVersion;
}

export function packRelay(output: string): Promise<{ readonly sha256: string }> {
  return packWorkspace(relayWorkspace, output);
}

export function packCloud(output: string): Promise<{ readonly sha256: string }> {
  return packWorkspace(cloudWorkspace, output);
}

async function packWorkspace(
  workspace: PackedWorkspace,
  output: string,
): Promise<{ readonly sha256: string }> {
  const files = workspaceFiles(workspace);
  const stage = mkdtempSync(join(tmpdir(), 'trk-relay-pack-'));
  try {
    chmodSync(stage, 0o755);
    for (const file of files) {
      const target = join(stage, file.path);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(file.source, target);
    }
    const manifest = manifestOf(join(workspace.folder, 'package.json'));
    writeFileSync(
      join(stage, 'package.json'),
      `${JSON.stringify({ ...manifest.raw, version: versionOf(workspace, files) }, null, 2)}\n`,
    );
    await runFile('tar', ['-czf', output, '-C', stage, '.']);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return { sha256: createHash('sha256').update(readFileSync(output)).digest('hex') };
}

function workspaceFiles(workspace: PackedWorkspace): RelayFile[] {
  const manifest = manifestOf(join(workspace.folder, 'package.json'));
  const own = workspace.contents.flatMap((folder) =>
    filesUnder(workspace.folder, folder).map((path) => ({
      path,
      source: join(workspace.folder, path),
    })),
  );
  const resolve = createRequire(join(workspace.folder, 'package.json'));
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
    { path: 'package.json', source: join(workspace.folder, 'package.json') },
    ...own,
    ...dependencies,
  ].sort((left, right) => left.path.localeCompare(right.path));
}

function versionOf(workspace: PackedWorkspace, files: readonly RelayFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path);
    hash.update('\0');
    hash.update(readFileSync(file.source));
    hash.update('\0');
  }
  const { version } = manifestOf(join(workspace.folder, 'package.json'));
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
